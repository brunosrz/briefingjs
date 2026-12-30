// Emissão .fig a partir do bundle de captura.
//
// O arquivo segue o formato real que o Figma importa: mensagem
// NODE_CHANGES com nós planos (guid, phase, parentIndex), documento
// e páginas como nós, variáveis/coleção numa página interna,
// componente como SYMBOL e instância com symbolData, texto com
// textData e geometria desenhada como blob de comandos. Os nomes,
// kinds, ids de campo e valores de enum do schema são os do
// formato; só entra o subconjunto que esta emissão escreve.
//
// Auto Layout sempre onde puder (Bruno, 2026-12-29): container
// flex/grid/block cujo layout o Figma reproduz a partir de
// padding/gap/justify/align/wrap nasce com stackMode configurado,
// provado simulando a geometria capturada; onde o relayout
// deslocaria, posição absoluta capturada manda. Tema claro/escuro
// vira coleção de variáveis com
// dois modes, mode explícito ancorado em cada nó da tela e fundo
// da tela literal — resolução de variável na importação já se
// mostrou capaz de inverter frame claro/escuro no Figma real.

import { createHash } from "node:crypto";
import { splitTopLevel } from "../capture/preprocess.js";
import { semanticComponentName } from "../core/components.js";
import { deriveAxisSizing } from "../core/layout-sizing.js";
import type { CaptureBundle, CaptureNode } from "../core/model.js";
import { detectStateComponents } from "../core/state-diff.js";
import { applyLibHandlers } from "../libs/index.js";
import type {
  FigEffect,
  FigGuidParts,
  FigMessage,
  FigNodeChange,
  FigPaint,
  FigRecord,
  FigTransform,
  FigVariableMode,
} from "../vtypes/index.js";
import { writeFig } from "./fig-file.js";
import { estimateTextWidthPx } from "./fig-nodes.js";
import type { KiwiSchema, KiwiValue } from "./kiwi.js";

type Rgba = { r: number; g: number; b: number; a: number };
type ThemeName = "light" | "dark";

// Fundo da pagina (CANVAS) sempre #1d1d1d (Bruno, 2026-12-29),
// nunca o branco E5E5E5 padrao do Figma. Fonte unica pros dois
// emissores: fiel (este arquivo) e plano (plan-fig.ts).
export const PAGE_BACKGROUND_COLOR: Rgba = {
  r: 0x1d / 255,
  g: 0x1d / 255,
  b: 0x1d / 255,
  a: 1,
};

// ---------------------------------------------------------------------
// Schema kiwi do .fig, declared em tabelas compactas:
// enum "NOME=valor ...", struct "campo:tipo ..." (valor = ordem),
// message "campo:tipo=id ..." com [] marcando campo array.
// ---------------------------------------------------------------------

function enumDefinition(name: string, spec: string) {
  return {
    name,
    type: "enum" as const,
    fields: spec.split(" ").map((member) => {
      const [fieldName = "", rawValue = "0"] = member.split("=");
      return { name: fieldName, type: "uint", value: Number(rawValue) };
    }),
  };
}

function structDefinition(name: string, spec: string) {
  return {
    name,
    type: "struct" as const,
    fields: spec.split(" ").map((member, index) => {
      const array = member.endsWith("[]");
      const [fieldName = "", fieldType = ""] = (
        array ? member.slice(0, -2) : member
      ).split(":");
      return {
        name: fieldName,
        type: fieldType,
        value: index + 1,
        ...(array ? { array: true } : {}),
      };
    }),
  };
}

function messageDefinition(name: string, spec: string) {
  return {
    name,
    type: "message" as const,
    fields: spec.split(" ").map((member) => {
      const match = member.match(/^([^:=]+):([^[=]+)(\[\])?=(\d+)$/);
      if (!match) throw new Error(`schema .fig: field inválido ${member}`);
      return {
        name: match[1] ?? "",
        type: match[2] ?? "",
        value: Number(match[4]),
        ...(match[3] ? { array: true } : {}),
      };
    }),
  };
}

export const FIG_SCHEMA: KiwiSchema = {
  definitions: [
    enumDefinition("MessageType", "JOIN_START=0 NODE_CHANGES=1"),
    enumDefinition("NodePhase", "CREATED=0 REMOVED=1"),
    enumDefinition(
      "NodeType",
      "NONE=0 DOCUMENT=1 CANVAS=2 GROUP=3 FRAME=4 VECTOR=6 RECTANGLE=10 ROUNDED_RECTANGLE=12 TEXT=13 SYMBOL=15 INSTANCE=16 VARIABLE=28 VARIABLE_SET=31",
    ),
    enumDefinition("BlendMode", "PASS_THROUGH=0 NORMAL=1"),
    // EffectType/Effect/effects=43 conferidos no schema kiwi real
    // extraído de .fig (grida fig.kiwi): INNER=0 DROP=1
    // FOREGROUND_BLUR=2 BACKGROUND_BLUR=3.
    enumDefinition(
      "EffectType",
      "INNER_SHADOW=0 DROP_SHADOW=1 FOREGROUND_BLUR=2 BACKGROUND_BLUR=3",
    ),
    enumDefinition(
      "PaintType",
      "SOLID=0 GRADIENT_LINEAR=1 GRADIENT_RADIAL=2 IMAGE=5",
    ),
    enumDefinition("ImageScaleMode", "STRETCH=0 FIT=1 FILL=2 TILE=3"),
    enumDefinition("WindingRule", "NONZERO=0 ODD=1"),
    enumDefinition("StrokeAlign", "CENTER=0 INSIDE=1 OUTSIDE=2"),
    enumDefinition("StrokeJoin", "MITER=0 BEVEL=1 ROUND=2"),
    enumDefinition("StrokeCap", "NONE=0 ROUND=1 SQUARE=2"),
    enumDefinition("ConstraintType", "MIN=0 CENTER=1 MAX=2 STRETCH=3 SCALE=4"),
    enumDefinition("StackMode", "NONE=0 HORIZONTAL=1 VERTICAL=2 GRID=3"),
    enumDefinition("StackAlign", "MIN=0 CENTER=1 MAX=2 BASELINE=3"),
    enumDefinition(
      "StackJustify",
      "MIN=0 CENTER=1 MAX=2 SPACE_EVENLY=3 SPACE_BETWEEN=4 SPACE_AROUND=5 SPACE_EVENLY_CSS=6",
    ),
    enumDefinition(
      "StackCounterAlign",
      "MIN=0 CENTER=1 MAX=2 STRETCH=3 AUTO=4 BASELINE=5",
    ),
    enumDefinition("StackSize", "FIXED=0 RESIZE_TO_FIT=1"),
    enumDefinition("StackWrap", "NO_WRAP=0 WRAP=1"),
    enumDefinition("StackCounterAlignContent", "AUTO=0 SPACE_BETWEEN=1"),
    enumDefinition("StackPositioning", "AUTO=0 ABSOLUTE=1"),
    // ScrollBehavior/scrollBehavior=186 (mesma fonte kiwi):
    // position sticky/fixed do CSS vira comportamento de
    // rolagem do prototipo, senao o cabecalho sticky some da
    // apresentacao ao rolar e tema/idioma ficam inclicaveis.
    enumDefinition(
      "ScrollBehavior",
      "SCROLLS=0 FIXED_WHEN_CHILD_OF_SCROLLING_FRAME=1 STICKY_SCROLLS=2",
    ),
    enumDefinition(
      "TextAlignHorizontal",
      "LEFT=0 CENTER=1 RIGHT=2 JUSTIFIED=3",
    ),
    enumDefinition("TextAlignVertical", "TOP=0 CENTER=1 BOTTOM=2"),
    enumDefinition("TextAutoResize", "NONE=0 WIDTH_AND_HEIGHT=1 HEIGHT=2"),
    enumDefinition(
      "TextCase",
      "ORIGINAL=0 UPPER=1 LOWER=2 TITLE=3 SMALL_CAPS=4",
    ),
    enumDefinition("TextDecoration", "NONE=0 UNDERLINE=1 STRIKETHROUGH=2"),
    enumDefinition("NumberUnits", "RAW=0 PIXELS=1 PERCENT=2"),
    enumDefinition("LineType", "PLAIN=0 ORDERED_LIST=1 UNORDERED_LIST=2"),
    enumDefinition("SourceDirectionality", "AUTO=0 LTR=1 RTL=2"),
    enumDefinition("DocumentColorProfile", "LEGACY=0 SRGB=1 DISPLAY_P3=2"),
    enumDefinition("EmojiImageSet", "APPLE=0 NOTO=1"),
    enumDefinition(
      "VariableResolvedDataType",
      "BOOLEAN=0 FLOAT=1 STRING=2 ALIAS=3 COLOR=4 MAP=5",
    ),
    enumDefinition(
      "VariableDataType",
      "BOOLEAN=0 FLOAT=1 STRING=2 ALIAS=3 COLOR=4 EXPRESSION=5 MAP=6",
    ),
    // Expressao de variavel (mesma fonte kiwi): RESOLVE_VARIANT
    // liga a propriedade de variante da instancia numa variavel
    // string — e o estado unico que sincroniza barra e painel
    // separados, porque Change to so vale dentro do mesmo set.
    enumDefinition(
      "ExpressionFunction",
      "ADDITION=0 SUBTRACTION=1 RESOLVE_VARIANT=2 MULTIPLY=3 DIVIDE=4 EQUALS=5 NOT_EQUAL=6 LESS_THAN=7 LESS_THAN_OR_EQUAL=8 GREATER_THAN=9 GREATER_THAN_OR_EQUAL=10 AND=11 OR=12 NOT=13 VAR_MODE_LOOKUP=16 NEGATE=17",
    ),
    enumDefinition(
      "VariableScope",
      "ALL_SCOPES=0 TEXT_CONTENT=1 CORNER_RADIUS=2 WIDTH_HEIGHT=3 GAP=4 ALL_FILLS=5 FRAME_FILL=6 SHAPE_FILL=7 TEXT_FILL=8 STROKE=9",
    ),
    // Variant set, reaction e binding de texto: ids conferidos no
    // schema kiwi real extraido de .fig e publicado pelo grida
    // (gridaco/grida, .ref/figma/fig.kiwi, Apache-2.0; snapshot
    // 2025-12, lido em 2026-12-28). A fonte foi validada contra ids
    // ja provados neste repo (effects=43, dashPattern=13,
    // symbolData=113, variableSetModes=312, colorVar=21): todos
    // batem. Sem login Figma: o schema vai embutido no arquivo e a
    // descoberta e ler o schema, nao esperar sessao.
    enumDefinition(
      "ComponentPropType",
      "BOOL=0 TEXT=1 COLOR=2 INSTANCE_SWAP=3 VARIANT=4 NUMBER=5 IMAGE=6 SLOT=7",
    ),
    enumDefinition(
      "ComponentPropNodeField",
      "VISIBLE=0 TEXT_DATA=1 OVERRIDDEN_SYMBOL_ID=2 INHERIT_FILL_STYLE_ID=3 SLOT_CONTENT_ID=4",
    ),
    enumDefinition(
      "InteractionType",
      "ON_CLICK=0 AFTER_TIMEOUT=1 MOUSE_IN=2 MOUSE_OUT=3 ON_HOVER=4 MOUSE_DOWN=5 MOUSE_UP=6 ON_PRESS=7 NONE=8 DRAG=9 ON_KEY_DOWN=10 ON_VOICE=11 ON_MEDIA_HIT=12 ON_MEDIA_END=13 MOUSE_ENTER=14 MOUSE_LEAVE=15",
    ),
    enumDefinition(
      "ConnectionType",
      "NONE=0 INTERNAL_NODE=1 URL=2 BACK=3 CLOSE=4 SET_VARIABLE=5 UPDATE_MEDIA_RUNTIME=6 CONDITIONAL=7 SET_VARIABLE_MODE=8 OBJECT_ANIMATION=9",
    ),
    enumDefinition(
      "NavigationType",
      "NAVIGATE=0 OVERLAY=1 SWAP=2 SWAP_STATE=3 SCROLL_TO=4",
    ),
    enumDefinition(
      "TransitionType",
      "INSTANT_TRANSITION=0 DISSOLVE=1 FADE=2 SLIDE_FROM_LEFT=3 SLIDE_FROM_RIGHT=4 SLIDE_FROM_TOP=5 SLIDE_FROM_BOTTOM=6 PUSH_FROM_LEFT=7 PUSH_FROM_RIGHT=8 PUSH_FROM_TOP=9 PUSH_FROM_BOTTOM=10 MOVE_FROM_LEFT=11 MOVE_FROM_RIGHT=12 MOVE_FROM_TOP=13 MOVE_FROM_BOTTOM=14 SLIDE_OUT_TO_LEFT=15 SLIDE_OUT_TO_RIGHT=16 SLIDE_OUT_TO_TOP=17 SLIDE_OUT_TO_BOTTOM=18 MOVE_OUT_TO_LEFT=19 MOVE_OUT_TO_RIGHT=20 MOVE_OUT_TO_TOP=21 MOVE_OUT_TO_BOTTOM=22 MAGIC_MOVE=23 SMART_ANIMATE=24 SCROLL_ANIMATE=25",
    ),
    enumDefinition(
      "EasingType",
      "IN_CUBIC=0 OUT_CUBIC=1 INOUT_CUBIC=2 LINEAR=3 IN_BACK_CUBIC=4 OUT_BACK_CUBIC=5 INOUT_BACK_CUBIC=6 CUSTOM_CUBIC=7 SPRING=8 GENTLE_SPRING=9 CUSTOM_SPRING=10 SPRING_PRESET_ONE=11 SPRING_PRESET_TWO=12 SPRING_PRESET_THREE=13",
    ),
    enumDefinition(
      "VariableField",
      "MISSING=0 CORNER_RADIUS=1 PARAGRAPH_SPACING=2 PARAGRAPH_INDENT=3 STROKE_WEIGHT=4 STACK_SPACING=5 STACK_PADDING_LEFT=6 STACK_PADDING_TOP=7 STACK_PADDING_RIGHT=8 STACK_PADDING_BOTTOM=9 VISIBLE=10 TEXT_DATA=11 WIDTH=12 HEIGHT=13 RECTANGLE_TOP_LEFT_CORNER_RADIUS=14 RECTANGLE_TOP_RIGHT_CORNER_RADIUS=15 RECTANGLE_BOTTOM_LEFT_CORNER_RADIUS=16 RECTANGLE_BOTTOM_RIGHT_CORNER_RADIUS=17 BORDER_TOP_WEIGHT=18 BORDER_BOTTOM_WEIGHT=19 BORDER_LEFT_WEIGHT=20 BORDER_RIGHT_WEIGHT=21 VARIANT_PROPERTIES=22 STACK_COUNTER_SPACING=23 MIN_WIDTH=24 MAX_WIDTH=25 MIN_HEIGHT=26 MAX_HEIGHT=27 FONT_FAMILY=28 FONT_STYLE=29 FONT_VARIATIONS=30 OPACITY=31 FONT_SIZE=32 LETTER_SPACING=34 LINE_HEIGHT=36 OVERRIDDEN_SYMBOL_ID=37 HYPERLINK=38 CMS_SERIALIZED_RICH_TEXT_DATA=39 SLOT_CONTENT_ID=40 GRID_ROW_GAP=41 GRID_COLUMN_GAP=42 X_POSITION=43 Y_POSITION=44 ROTATION=45",
    ),
    structDefinition("GUID", "sessionID:uint localID:uint"),
    structDefinition("Color", "r:float g:float b:float a:float"),
    structDefinition("Vector", "x:float y:float"),
    structDefinition(
      "Matrix",
      "m00:float m01:float m02:float m10:float m11:float m12:float",
    ),
    structDefinition("ParentIndex", "guid:GUID position:string"),
    structDefinition(
      "FontName",
      "family:string style:string postscript:string",
    ),
    structDefinition("Number", "value:float units:NumberUnits"),
    // Blob é struct com byte[]: o campo carrega a marca de array.
    structDefinition("Blob", "bytes:byte[]"),
    structDefinition("ColorStop", "color:Color position:float"),
    messageDefinition("Image", "hash:byte[]=1 name:string=2"),
    // O vínculo paint↔variável mora em colorVar/stopsVar: VariableData
    // ALIAS/COLOR apontando pro guid do nó VARIABLE local, sem key nem
    // assetRef (esses endereçam asset de biblioteca publicada e fazem
    // a variável sumir do painel). color/stops ficam como fallback
    // literal do mode da tela.
    messageDefinition(
      "ColorStopVar",
      "color:Color=1 colorVar:VariableData=2 position:float=3",
    ),
    messageDefinition(
      "Paint",
      "type:PaintType=1 color:Color=2 opacity:float=3 visible:bool=4 blendMode:BlendMode=5 stops:ColorStop[]=6 transform:Matrix=7 image:Image=8 imageScaleMode:ImageScaleMode=10 originalImageWidth:uint=19 originalImageHeight:uint=20 colorVar:VariableData=21 stopsVar:ColorStopVar[]=23 altText:string=33",
    ),
    messageDefinition(
      "Path",
      "windingRule:WindingRule=1 commandsBlob:uint=2 styleID:uint=3",
    ),
    // VectorData (vectorData=48 no NodeChange): a fonte da
    // geometria do VECTOR, ids do schema kiwi real (grida
    // fig.kiwi). fillGeometry e cache derivado; sem a fonte a
    // instancia deriva conteudo vazio do simbolo.
    messageDefinition(
      "VectorData",
      "vectorNetworkBlob:uint=1 normalizedSize:Vector=2 styleOverrideTable:NodeChange[]=3",
    ),
    messageDefinition(
      "TextLineData",
      "lineType:LineType=1 styleId:int=10 indentationLevel:int=2 sourceDirectionality:SourceDirectionality=9 listStartOffset:int=7 isFirstLineOfList:bool=8",
    ),
    messageDefinition(
      "TextData",
      "characters:string=1 characterStyleIDs:uint[]=2 styleOverrideTable:NodeChange[]=3 lines:TextLineData[]=12",
    ),
    messageDefinition(
      "Effect",
      "type:EffectType=1 color:Color=2 offset:Vector=3 radius:float=4 visible:bool=5 blendMode:BlendMode=6 spread:float=7 showShadowBehindNode:bool=8",
    ),
    messageDefinition("GUIDPath", "guids:GUID[]=1"),
    messageDefinition(
      "SymbolData",
      "symbolID:GUID=1 symbolOverrides:NodeChange[]=2 uniformScaleFactor:float=3",
    ),
    messageDefinition("AssetRef", "key:string=1 version:string=2"),
    messageDefinition("VariableID", "guid:GUID=1 assetRef:AssetRef=2"),
    messageDefinition("VariableSetID", "guid:GUID=1 assetRef:AssetRef=2"),
    messageDefinition(
      "VariableAnyValue",
      "boolValue:bool=1 textValue:string=2 floatValue:float=3 alias:VariableID=4 colorValue:Color=5 expressionValue:Expression=6 mapValue:VariableMap=7",
    ),
    messageDefinition(
      "Expression",
      "expressionFunction:ExpressionFunction=1 expressionArguments:VariableData[]=2",
    ),
    messageDefinition(
      "VariableMapValue",
      "key:string=1 value:VariableData=2 guidKey:GUID=3",
    ),
    messageDefinition("VariableMap", "values:VariableMapValue[]=1"),
    messageDefinition("PrototypeVariableTarget", "id:VariableID=1"),
    messageDefinition(
      "VariableData",
      "value:VariableAnyValue=1 dataType:VariableDataType=2 resolvedDataType:VariableResolvedDataType=3",
    ),
    messageDefinition(
      "VariableSetMode",
      "id:GUID=1 name:string=2 sortPosition:string=3",
    ),
    messageDefinition(
      "VariableDataValuesEntry",
      "modeID:GUID=1 variableData:VariableData=2",
    ),
    messageDefinition(
      "VariableDataValues",
      "entries:VariableDataValuesEntry[]=1",
    ),
    // Modo explícito da coleção num nó (o "apply variable mode" da
    // interface): sem ele todo frame resolve no mode padrão.
    messageDefinition(
      "VariableModeBySetMapEntry",
      "variableSetID:VariableSetID=1 variableModeID:GUID=2",
    ),
    messageDefinition(
      "VariableModeBySetMap",
      "entries:VariableModeBySetMapEntry[]=1",
    ),
    // Mensagens de variant/reaction/binding (mesma fonte acima).
    // Component set nao e NodeType: e FRAME com isStateGroup=225,
    // componentPropDefs=266 e stateGroupPropertyValueOrders=238;
    // cada variante e SYMBOL filho com variantPropSpecs=483.
    messageDefinition(
      "ComponentPropValue",
      "boolValue:bool=1 textValue:TextData=2 guidValue:GUID=3 floatValue:float=4",
    ),
    messageDefinition(
      "ComponentPropPreferredValues",
      "stringValues:string[]=1",
    ),
    messageDefinition(
      "ComponentPropDef",
      "id:GUID=1 name:string=2 initialValue:ComponentPropValue=3 sortPosition:string=4 parentPropDefId:GUID=5 type:ComponentPropType=6 isDeleted:bool=7 preferredValues:ComponentPropPreferredValues=8 varValue:VariableData=9 description:string=11",
    ),
    messageDefinition(
      "ComponentPropRef",
      "nodeField:uint=1 defID:GUID=2 zombieFallbackName:string=3 componentPropNodeField:ComponentPropNodeField=4 isDeleted:bool=5",
    ),
    messageDefinition(
      "ComponentPropAssignment",
      "defID:GUID=1 value:ComponentPropValue=2 varValue:VariableData=3",
    ),
    messageDefinition("VariantPropSpec", "propDefId:GUID=1 value:string=2"),
    messageDefinition(
      "StateGroupPropertyValueOrder",
      "property:string=1 values:string[]=2",
    ),
    messageDefinition(
      "PrototypeEvent",
      "interactionType:InteractionType=1 interactionMaintained:bool=2 interactionDuration:float=3 transitionTimeout:float=6",
    ),
    // Condicional nativo (mesma fonte; formato conferido no
    // exportador open source FigCraft, prototype.rs): action
    // CONDITIONAL carrega conditionalActions=24, cada bloco com
    // condition=2 (VariableData; alias bool resolve BOOLEAN) e
    // actions=1; bloco sem condition e o else. E o toggle de
    // tema: se is-light, Escuro; senao, Claro.
    messageDefinition(
      "ConditionalActions",
      "actions:PrototypeAction[]=1 condition:VariableData=2",
    ),
    messageDefinition(
      "PrototypeAction",
      "transitionNodeID:GUID=1 transitionType:TransitionType=2 transitionDuration:float=3 easingType:EasingType=4 transitionTimeout:float=5 transitionShouldSmartAnimate:bool=6 connectionType:ConnectionType=7 connectionURL:string=8 overlayRelativePosition:Vector=9 navigationType:NavigationType=10 transitionPreserveScroll:bool=11 easingFunction:float[]=12 targetVariableID:GUID=14 targetVariableValue:VariableAnyValue=15 targetVariable:PrototypeVariableTarget=19 targetVariableData:VariableData=20 conditions:VariableData[]=23 conditionalActions:ConditionalActions[]=24 targetVariableSetID:VariableSetID=27 targetVariableModeID:GUID=28 targetVariableSetKey:string=29",
    ),
    messageDefinition(
      "PrototypeInteraction",
      "id:GUID=1 event:PrototypeEvent=2 actions:PrototypeAction[]=3 isDeleted:bool=4 stateManagementVersion:int=5",
    ),
    // Flow starting point (mesma fonte): mensagem no frame inicial
    // (prototypeStartingPoint=249) e guid dele na pagina
    // (prototypeStartNodeID=140).
    messageDefinition(
      "PrototypeStartingPoint",
      "name:string=1 description:string=2 position:string=3",
    ),
    // Binding de texto: parameterConsumptionMap=445 no no (experimento
    // nativo baixado 2026-12-28: chip titulo aparece), entrada SEM
    // nodeField, variableField=TEXT_DATA (11), alias pra variavel
    // STRING. variableConsumptionMap=307 era o mapa errado e o chip
    // nao aparecia. Reaction no formato do Figma:
    // isDeleted=false e stateManagementVersion=1 presentes.
    messageDefinition(
      "VariableDataMapEntry",
      "nodeField:uint=1 variableData:VariableData=2 variableField:VariableField=3",
    ),
    messageDefinition("VariableDataMap", "entries:VariableDataMapEntry[]=1"),
    messageDefinition(
      "NodeChange",
      [
        "guid:GUID=1 phase:NodePhase=2 parentIndex:ParentIndex=3",
        "type:NodeType=4 name:string=5 visible:bool=6 locked:bool=7",
        "opacity:float=8 blendMode:BlendMode=9 size:Vector=11",
        "transform:Matrix=12 dashPattern:float[]=13",
        "backgroundEnabled:bool=15",
        "backgroundOpacity:float=19 cornerRadius:float=20",
        "fontSize:float=21 paragraphIndent:float=22",
        "paragraphSpacing:float=23 strokeWeight:float=26",
        "textTracking:float=27 horizontalConstraint:ConstraintType=28",
        "strokeAlign:StrokeAlign=29 strokeCap:StrokeCap=30",
        "strokeJoin:StrokeJoin=31",
        "textAlignHorizontal:TextAlignHorizontal=32",
        "textAlignVertical:TextAlignVertical=33 textCase:TextCase=34",
        "textDecoration:TextDecoration=35",
        "verticalConstraint:ConstraintType=37 fillPaints:Paint[]=38",
        "strokePaints:Paint[]=39 lineHeight:Number=40",
        "fontName:FontName=41 textData:TextData=42 effects:Effect[]=43",
        "textAutoResize:TextAutoResize=46 backgroundColor:Color=50",
        "fillGeometry:Path[]=51 strokeGeometry:Path[]=52 vectorData:VectorData=48",
        "stackMode:StackMode=105 stackSpacing:float=107",
        "symbolData:SymbolData=113 frameMaskDisabled:bool=115",
        // Instancia nativa carrega o derivado do simbolo:
        // derivedSymbolData=125 (NodeChange[] com guidPath=111 +
        // fillGeometry de cada descendente) e
        // derivedSymbolDataLayoutVersion=196 (experimento de 6
        // variantes baixado 2026-12-28, ciclo completo trocando;
        // nosso schema nem tinha os campos e a instancia nascia
        // sem derivado).
        "guidPath:GUIDPath=111 derivedSymbolData:NodeChange[]=125",
        "derivedSymbolDataLayoutVersion:int=196",
        "fontVariantCommonLigatures:bool=127",
        "fontVariantContextualLigatures:bool=128 internalOnly:bool=142",
        "rectangleTopLeftCornerRadius:float=145",
        "rectangleTopRightCornerRadius:float=146",
        "rectangleBottomRightCornerRadius:float=147",
        "rectangleBottomLeftCornerRadius:float=148",
        "rectangleCornerRadiiIndependent:bool=149",
        "letterSpacing:Number=165 isPublishable:bool=174",
        "isSymbolPublishable:bool=123 fontVersion:string=202",
        "textUserLayoutVersion:uint=203 stackVerticalPadding:float=210",
        "stackHorizontalPadding:float=209 stackCounterSizing:StackSize=221",
        "stackPrimarySizing:StackSize=229",
        "stackPrimaryAlignItems:StackJustify=230",
        "stackCounterAlignItems:StackAlign=231",
        "stackChildPrimaryGrow:float=232 stackPaddingRight:float=233",
        "stackPaddingBottom:float=234",
        "stackChildAlignSelf:StackCounterAlign=236",
        "stackPositioning:StackPositioning=269 textBidiVersion:uint=279",
        "bordersTakeSpace:bool=294",
        "variableSetModes:VariableSetMode[]=312",
        "variableSetID:VariableSetID=313",
        "variableResolvedType:VariableResolvedDataType=314",
        "variableDataValues:VariableDataValues=315",
        "variableModeBySetMap:VariableModeBySetMap=316 key:string=319",
        "sortPosition:string=320 stackWrap:StackWrap=323",
        "stackCounterSpacing:float=324",
        "documentColorProfile:DocumentColorProfile=349",
        "variableScopes:VariableScope[]=353 emojiImageSet:EmojiImageSet=391",
        "isStateGroup:bool=225 prototypeInteractions:PrototypeInteraction[]=226",
        "prototypeStartingPoint:PrototypeStartingPoint=249",
        "prototypeStartNodeID:GUID=140",
        "stateGroupPropertyValueOrders:StateGroupPropertyValueOrder[]=238",
        "componentPropDefs:ComponentPropDef[]=266",
        "componentPropRefs:ComponentPropRef[]=267",
        "componentPropAssignments:ComponentPropAssignment[]=268",
        "variableConsumptionMap:VariableDataMap=307 parameterConsumptionMap:VariableDataMap=445",
        "version:string=171 userFacingVersion:string=399 sharedSymbolVersion:string=126 isCollectionExtendable:bool=385",
        "variantPropSpecs:VariantPropSpec[]=483",
        "textExplicitLayoutVersion:uint=396 autoRename:bool=14",
        "stackCounterAlignContent:StackCounterAlignContent=343",
        "stackLayoutVersion:uint=525 styleID:uint=526",
        "scrollBehavior:ScrollBehavior=186",
      ].join(" "),
    ),
    messageDefinition(
      "Message",
      "type:MessageType=1 sessionID:uint=2 nodeChanges:NodeChange[]=4 blobs:Blob[]=6",
    ),
  ],
};

// ---------------------------------------------------------------------
// Cores CSS -> RGBA normalizado
// ---------------------------------------------------------------------

// Só hex e rgb()/rgba(): é o que valor de token e fundo de página
// usam, e é o critério de "token é cor" na coleção de variáveis.
function basicColor(value: string | undefined): Rgba | null {
  if (!value) return null;
  const hex = value.match(/^#([0-9a-f]{3,8})$/i);
  if (hex) {
    let digits = hex[1] ?? "";
    if (digits.length === 3 || digits.length === 4)
      digits = [...digits].map((digit) => digit + digit).join("");
    if (digits.length === 6) digits += "ff";
    if (digits.length !== 8) return null;
    const packed = Number.parseInt(digits, 16);
    return {
      r: ((packed >>> 24) & 255) / 255,
      g: ((packed >>> 16) & 255) / 255,
      b: ((packed >>> 8) & 255) / 255,
      a: (packed & 255) / 255,
    };
  }
  const rgb = value.match(
    /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\)/,
  );
  if (!rgb) return null;
  return {
    r: Number(rgb[1]) / 255,
    g: Number(rgb[2]) / 255,
    b: Number(rgb[3]) / 255,
    a: rgb[4] === undefined ? 1 : Number(rgb[4]),
  };
}

const NAMED_COLORS = new Map<string, string>(
  (
    "white #ffffff black #000000 red #ff0000 green #008000 blue #0000ff " +
    "yellow #ffff00 orange #ffa500 purple #800080 pink #ffc0cb " +
    "brown #a52a2a gray #808080 grey #808080 silver #c0c0c0 gold #ffd700 " +
    "cyan #00ffff magenta #ff00ff lime #00ff00 navy #000080 teal #008080 " +
    "olive #808000 maroon #800000 aqua #00ffff fuchsia #ff00ff " +
    "coral #ff7f50 salmon #fa8072 khaki #f0e68c beige #f5f5dc " +
    "ivory #fffff0 lavender #e6e6fa turquoise #40e0d0 violet #ee82ee " +
    "indigo #4b0082 crimson #dc143c tomato #ff6347 steelblue #4682b4 " +
    "seagreen #2e8b57 skyblue #87ceeb slategray #708090 dimgray #696969 " +
    "darkgray #a9a9a9 lightgray #d3d3d3 whitesmoke #f5f5f5 snow #fffafa " +
    "rebeccapurple #663399"
  )
    .split(" ")
    .reduce<[string, string][]>((pairs, token, index, all) => {
      if (index % 2 === 0) pairs.push([token, all[index + 1] ?? ""]);
      return pairs;
    }, []),
);

function channelValue(raw: string | undefined): number {
  if (raw === undefined) return 0;
  return raw.endsWith("%") ? Number(raw.slice(0, -1)) / 100 : Number(raw);
}

function hslColor(
  hueRaw: string,
  saturationRaw: string,
  lightnessRaw: string,
  alphaRaw: string | undefined,
): Rgba {
  const hue = (Number(hueRaw) % 360) / 360;
  const saturation = Number(saturationRaw) / 100;
  const lightness = Number(lightnessRaw) / 100;
  const alpha = alphaRaw === undefined ? 1 : channelValue(alphaRaw);
  if (saturation === 0)
    return { r: lightness, g: lightness, b: lightness, a: alpha };
  const upper =
    lightness <= 0.5
      ? lightness * (1 + saturation)
      : lightness + saturation - lightness * saturation;
  const lower = 2 * lightness - upper;
  const channel = (turn: number): number => {
    let x = turn;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return lower + (upper - lower) * 6 * x;
    if (x < 1 / 2) return upper;
    if (x < 2 / 3) return lower + (upper - lower) * (2 / 3 - x) * 6;
    return lower;
  };
  return {
    r: channel(hue + 1 / 3),
    g: channel(hue),
    b: channel(hue - 1 / 3),
    a: alpha,
  };
}

// Mistura ponderada de color-mix com alfa (pré-multiplicada).
function mixedColor(inner: string): Rgba | null {
  const parts = splitTopLevel(inner);
  const readPart = (
    part: string | undefined,
  ): { color: Rgba; weight: number } | null => {
    if (part === undefined) return null;
    const match = part.trim().match(/^([\s\S]+?)(?:\s+([\d.]+)%)?$/);
    if (!match) return null;
    const color = parseCssColor(match[1]?.trim());
    if (!color) return null;
    return {
      color,
      weight: match[2] === undefined ? -1 : Number(match[2]) / 100,
    };
  };
  const first = readPart(parts[0]);
  const second = readPart(parts[1]);
  if (!first || !second) return first?.color ?? null;
  let weightFirst = first.weight;
  let weightSecond = second.weight;
  if (weightFirst < 0 && weightSecond < 0) {
    weightFirst = 0.5;
    weightSecond = 0.5;
  } else if (weightFirst < 0) weightFirst = 1 - weightSecond;
  else if (weightSecond < 0) weightSecond = 1 - weightFirst;
  const total = weightFirst + weightSecond || 1;
  const alpha =
    (first.color.a * weightFirst + second.color.a * weightSecond) / total;
  const blend = (x: number, y: number): number =>
    Math.min(
      1,
      (x * first.color.a * weightFirst + y * second.color.a * weightSecond) /
        Math.max(0.0001, alpha * total),
    );
  return {
    r: blend(first.color.r, second.color.r),
    g: blend(first.color.g, second.color.g),
    b: blend(first.color.b, second.color.b),
    a: alpha,
  };
}

// Cor completa de estilo computado: nomeada, color(srgb ...), hsl,
// color-mix, transparent; currentcolor quem chama resolve.
function parseCssColor(value: string | undefined): Rgba | null {
  if (!value) return null;
  const cleaned = value.trim().toLowerCase();
  if (cleaned === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  if (cleaned === "currentcolor") return null;
  const named = NAMED_COLORS.get(cleaned);
  if (named) return basicColor(named);
  // color-mix computado serializa como color(srgb r g b / a) no
  // Chromium; sem parsear, o anel decorativo perdia a borda.
  const srgb = cleaned.match(
    /^color\(\s*srgb\s+([\d.]+%?)\s+([\d.]+%?)\s+([\d.]+%?)(?:\s*\/\s*([\d.]+%?))?\s*\)$/,
  );
  if (srgb)
    return {
      r: channelValue(srgb[1]),
      g: channelValue(srgb[2]),
      b: channelValue(srgb[3]),
      a: srgb[4] === undefined ? 1 : channelValue(srgb[4]),
    };
  const hsl = cleaned.match(
    /hsla?\(\s*([\d.]+)(?:deg)?[,\s]+([\d.]+)%[,\s]+([\d.]+)%(?:[,\s/]+([\d.]+%?))?\)/,
  );
  if (hsl) return hslColor(hsl[1] ?? "0", hsl[2] ?? "0", hsl[3] ?? "0", hsl[4]);
  const mix = cleaned.match(/^color-mix\(\s*in\s+[\w-]+\s*,\s*([\s\S]+)\)$/);
  if (mix?.[1]) {
    const mixed = mixedColor(mix[1]);
    if (mixed) return mixed;
  }
  return basicColor(value);
}

// ---------------------------------------------------------------------
// Medida CSS -> px: rem/em/%/vw/vh/clamp/min/max/calc e aritmética
// ---------------------------------------------------------------------

export interface MeasureContext {
  /** Referência do %. */
  base?: number;
  viewportWidth?: number;
  viewportHeight?: number;
  /** Referência do em/ch/ex. */
  fontSize?: number;
}

function unitScale(
  unit: string | undefined,
  ctx: MeasureContext,
): number | null {
  switch (unit) {
    case "rem":
      return 16;
    case "em":
      return ctx.fontSize ?? 16;
    case "%":
      return ctx.base === undefined ? null : ctx.base / 100;
    case "vw":
    case "svw":
    case "dvw":
      return (ctx.viewportWidth ?? 1440) / 100;
    case "vh":
    case "svh":
    case "dvh":
      return (ctx.viewportHeight ?? 900) / 100;
    case "pt":
      return 4 / 3;
    case "ch":
    case "ex":
      return 0.5 * (ctx.fontSize ?? 16);
    default:
      return 1;
  }
}

export function measure(
  value: string | undefined,
  ctx: MeasureContext = {},
): number | null {
  if (!value) return null;
  const text = value.trim().toLowerCase();
  if (!text || text === "auto" || text === "none" || text === "normal")
    return null;
  const state = { pos: 0 };
  const skipSpaces = (): void => {
    while (text[state.pos] === " ") state.pos++;
  };

  const parseSum = (): number | null => {
    let result = parseProduct();
    if (result === null) return null;
    for (;;) {
      skipSpaces();
      const operator = text[state.pos];
      if (operator !== "+" && operator !== "-") return result;
      state.pos++;
      const other = parseProduct();
      if (other === null) return null;
      result = operator === "+" ? result + other : result - other;
    }
  };
  const parseProduct = (): number | null => {
    let result = parseAtom();
    if (result === null) return null;
    for (;;) {
      skipSpaces();
      const operator = text[state.pos];
      if (operator !== "*" && operator !== "/") return result;
      state.pos++;
      const other = parseAtom();
      if (other === null || (operator === "/" && other === 0)) return null;
      result = operator === "*" ? result * other : result / other;
    }
  };
  const parseAtom = (): number | null => {
    skipSpaces();
    const head = text[state.pos];
    if (head === "-" || head === "+") {
      state.pos++;
      const inner = parseAtom();
      return inner === null ? null : head === "-" ? -inner : inner;
    }
    if (head === "(") {
      state.pos++;
      const inner = parseSum();
      skipSpaces();
      if (text[state.pos] === ")") state.pos++;
      return inner;
    }
    const fn = text.slice(state.pos).match(/^(calc|clamp|min|max)\(/);
    if (fn?.[1]) {
      state.pos += fn[0].length;
      const args: number[] = [];
      for (;;) {
        const arg = parseSum();
        if (arg === null) return null;
        args.push(arg);
        skipSpaces();
        if (text[state.pos] !== ",") break;
        state.pos++;
      }
      if (text[state.pos] === ")") state.pos++;
      if (fn[1] === "calc") return args[0] ?? null;
      if (fn[1] === "min") return Math.min(...args);
      if (fn[1] === "max") return Math.max(...args);
      const [minimum = 0, preferred = 0, maximum = 0] = args;
      return Math.max(minimum, Math.min(preferred, maximum));
    }
    const number = text
      .slice(state.pos)
      .match(/^([\d.]+)(px|rem|em|%|vw|vh|svh|dvh|svw|dvw|pt|ch|ex)?/);
    if (!number?.[1]) return null;
    state.pos += number[0].length;
    const scale = unitScale(number[2], ctx);
    return scale === null ? null : Number(number[1]) * scale;
  };

  return parseSum();
}

// Atalho interno com o mesmo contrato de measure.
const px = measure;

// ---------------------------------------------------------------------
// Gradiente CSS -> Paint GRADIENT_* (paradas + transform)
// ---------------------------------------------------------------------

/** Transform do GRADIENT_LINEAR pro angulo CSS (0 = to top,
 *  180 = to bottom): u ao longo da direcao, v perpendicular
 *  (conferido no .fig real: to top = [[0,-1,1],[1,0,0]]). */
function linearGradientTransform(angle: number): FigTransform {
  const radians = (angle * Math.PI) / 180;
  const dx = Math.sin(radians);
  const dy = -Math.cos(radians);
  return {
    m00: dx,
    m01: dy,
    m02: 0.5 - 0.5 * (dx + dy),
    m10: -dy,
    m11: dx,
    m12: 0.5 - 0.5 * (-dy + dx),
  };
}

interface GradientStop {
  color: Rgba;
  raw: string;
  position: number | null;
}

function gradientPaints(
  ctx: EmitContext,
  image: string,
  size: Size,
): FigPaint[] {
  // Todas as camadas: hero::before tem dois radiais de glow;
  // emitir so a primeira apagava metade da atmosfera.
  // CSS: primeira camada por cima. fillPaints do Figma e
  // bottom->top (ultimo por cima): inverte, senao a ultima
  // camada CSS cobre as outras (pontinho verde sobre os demais).
  return splitTopLevel(image)
    .map((layer) => gradientPaint(ctx, layer.trim(), size))
    .filter((paint): paint is FigPaint => paint !== null)
    .reverse();
}

function gradientPaint(
  ctx: EmitContext,
  image: string,
  size: Size,
): FigPaint | null {
  const start = image.search(/(linear|radial)-gradient\(/i);
  if (start === -1) return null;
  const kind = image.slice(start).toLowerCase().startsWith("linear")
    ? "linear"
    : "radial";
  const open = image.indexOf("(", start);
  let depth = 1;
  let cursor = open + 1;
  while (cursor < image.length && depth > 0) {
    if (image[cursor] === "(") depth++;
    else if (image[cursor] === ")") depth--;
    cursor++;
  }
  const parts = splitTopLevel(image.slice(open + 1, cursor - 1));
  let angle = 180; // padrão CSS: to bottom
  let stopIndex = 0;
  const head = (parts[0] ?? "").trim().toLowerCase();
  const angleMatch = head.match(/^(-?[\d.]+)deg$/);
  const directionMatch = head.match(
    /^to\s+(top|bottom|left|right)(?:\s+(top|bottom|left|right))?$/,
  );
  if (angleMatch) {
    angle = Number(angleMatch[1]);
    stopIndex = 1;
  } else if (directionMatch) {
    const words = [directionMatch[1], directionMatch[2]];
    const vertical = words.find((w) => w === "top" || w === "bottom");
    const horizontal = words.find((w) => w === "left" || w === "right");
    const dx = horizontal === "right" ? 1 : horizontal === "left" ? -1 : 0;
    const dy = vertical === "bottom" ? 1 : vertical === "top" ? -1 : 0;
    angle = (Math.atan2(dx, -dy) * 180) / Math.PI;
    stopIndex = 1;
  } else if (
    kind === "radial" &&
    /^(circle|ellipse|closest|farthest|at\s)/.test(head)
  ) {
    stopIndex = 1;
  }
  // Centro radial medido: "at 76% 7%" (computed style do hero).
  // Centro medido em % (glow at 76% 7%) ou px (pontinhos do
  // terminal at 3.5px 50%): px normaliza pela caixa. So % fazia
  // os tres pontinhos nascerem no centro e virarem barrinha.
  const centerMatch =
    kind === "radial"
      ? head.match(/at\s+(-?[\d.]+)(%|px)\s+(-?[\d.]+)(%|px)/)
      : null;
  const centerX = centerMatch
    ? centerMatch[2] === "%"
      ? Number(centerMatch[1]) / 100
      : Number(centerMatch[1]) / Math.max(1, size.width)
    : 0.5;
  const centerY = centerMatch
    ? centerMatch[4] === "%"
      ? Number(centerMatch[3]) / 100
      : Number(centerMatch[3]) / Math.max(1, size.height)
    : 0.5;
  const rawStops = parts.slice(stopIndex);
  if (rawStops.length < 2) return null;
  const stops: GradientStop[] = [];
  for (const rawStop of rawStops) {
    const match = rawStop
      .trim()
      .match(
        /^([\s\S]+?)(?:\s+(-?[\d.]+)(%|px|rem|em)(?:\s+-?[\d.]+(?:%|px|rem|em))?)?$/,
      );
    if (!match?.[1]) return null;
    const color = styleColor(ctx, match[1].trim());
    if (!color) return null;
    // Posicao absoluta guarda px; radial converte pelo raio
    // medido abaixo, linear pela caixa.
    const position =
      match[2] === undefined
        ? null
        : match[3] === "%"
          ? Number(match[2]) / 100
          : Number(match[2]) * (match[3] === "px" ? 1 : 16);
    stops.push({ color, raw: match[1].trim(), position });
  }
  // Posições ausentes distribuem entre as vizinhas (regra CSS).
  const firstStop = stops[0];
  if (firstStop && firstStop.position === null) firstStop.position = 0;
  const lastStop = stops.at(-1);
  if (lastStop && lastStop.position === null) lastStop.position = 1;
  for (let i = 0; i < stops.length; i++) {
    if (stops[i]?.position !== null) continue;
    let end = i;
    while (end < stops.length && stops[end]?.position === null) end++;
    const from = stops[i - 1]?.position ?? 0;
    const to = stops[end]?.position ?? 1;
    for (let k = i; k < end; k++) {
      const stop = stops[k];
      if (stop)
        stop.position = from + ((to - from) * (k - i + 1)) / (end - i + 1);
    }
    i = end - 1;
  }
  let transform: FigTransform;
  if (kind === "linear") {
    // Stop em px vira fracao da diagonal da caixa.
    const diagonal = Math.max(1, Math.hypot(size.width, size.height));
    for (const stop of stops)
      if (stop.position !== null && stop.position > 1)
        stop.position = Math.min(1, stop.position / diagonal);
    transform = linearGradientTransform(angle);
  } else {
    // Raio medido = maior stop em px (glow: transparente em
    // 480px); sem stop absoluto, elipse da caixa. Transform
    // posiciona centro/raios normalizados: identidade esticava
    // o glow na caixa inteira e virava circulo solido.
    const radiusPx = Math.max(
      0,
      ...stops.map((stop) =>
        stop.position !== null && stop.position > 1 ? stop.position : 0,
      ),
    );
    if (radiusPx > 0) {
      for (const stop of stops)
        if (stop.position !== null && stop.position > 1)
          stop.position = Math.min(1, stop.position / radiusPx);
      const rx = radiusPx / Math.max(1, size.width);
      const ry = radiusPx / Math.max(1, size.height);
      // Paint.transform mapeia caixa do no -> espaco do gradiente
      // (centro 0.5,0.5, borda 0.5), igual ao linear: inversa do
      // bounding box. Direta trocava os glows de lado e virava
      // elipse gigante solida sob o terminal.
      transform = {
        m00: 1 / (2 * rx),
        m01: 0,
        m02: 0.5 - centerX / (2 * rx),
        m10: 0,
        m11: 1 / (2 * ry),
        m12: 0.5 - centerY / (2 * ry),
      };
    } else {
      transform = {
        m00: 1,
        m01: 0,
        m02: 0.5 - centerX,
        m10: 0,
        m11: 1,
        m12: 0.5 - centerY,
      };
    }
  }
  return {
    type: kind === "linear" ? "GRADIENT_LINEAR" : "GRADIENT_RADIAL",
    opacity: 1,
    visible: true,
    blendMode: "NORMAL",
    stops: stops.map((stop) => ({
      color: stop.color,
      position: stop.position ?? 0,
    })),
    // stopsVar espelha stops com o vínculo de variável de cada parada.
    stopsVar: stops.map((stop) => {
      // Stop translucido nunca liga token opaco pelo RGB: o
      // colorVar resolvia o alfa do glow como cor solida no
      // Figma real (circulo azul marcado). Alfa mora no stop.
      const ref =
        stop.color.a < 1 && !/^var\(/.test(stop.raw.trim())
          ? alphaVariableForPaint(ctx, stop.color)
          : variableForPaint(ctx, stop.raw, stop.color, "background");
      return {
        color: stop.color,
        ...(ref ? { colorVar: variableBinding(ref) } : {}),
        position: stop.position ?? 0,
      };
    }),
    transform,
  };
}

// ---------------------------------------------------------------------
// Grade de pontinhos: radial-gradient repetido com
// background-size em px (hero::after 24px, grafo/pdf 22px). Sem
// tratamento o gradientPaint estica um GRADIENT_RADIAL único na
// caixa inteira e a grade vira borrão gigante no Figma. O padrão
// vira filho VECTOR sintético background-pattern com um círculo
// por ponto; o pai fica só com o fundo sólido.
// ---------------------------------------------------------------------

/** Teto de pontos por grade: caixa enorme espaça o passo
 *  (stride inteiro) em vez de explodir o blob de geometria. */
export const MAX_PATTERN_DOTS = 5000;

/** Fade do mask-image linear sobre a grade: paradas de alfa
 *  (0..1) ao longo do angulo CSS; o fill dos pontos vira
 *  GRADIENT_LINEAR com a cor do ponto multiplicada pelo alfa. */
export interface PatternMaskFade {
  angle: number;
  stops: { position: number; alpha: number }[];
}

export interface BackgroundPattern {
  color: Rgba;
  maskFade: PatternMaskFade | null;
  dotRadius: number;
  stepX: number;
  stepY: number;
  /** Centro do primeiro ponto (background-position + `at`). */
  firstCenterX: number;
  firstCenterY: number;
  repeatX: boolean;
  repeatY: boolean;
}

function patternAxisOffset(
  token: string | undefined,
  box: number,
  step: number,
): number | null {
  if (token === undefined) return 0;
  const word = token.trim().toLowerCase();
  if (word === "left" || word === "top") return 0;
  if (word === "center") return (box - step) / 2;
  if (word === "right" || word === "bottom") return box - step;
  if (word.endsWith("%")) {
    const pct = Number.parseFloat(word);
    return Number.isFinite(pct) ? ((box - step) * pct) / 100 : null;
  }
  return px(word);
}

function patternMaskFadeOf(
  ctx: EmitContext,
  styles: Record<string, string>,
  size: Size,
): PatternMaskFade | null {
  const raw = styles["mask-image"] ?? styles["-webkit-mask-image"];
  if (!raw) return null;
  const layers = splitTopLevel(raw).filter((layer) => layer.trim());
  if (layers.length !== 1) return null;
  const layer = (layers[0] ?? "").trim();
  if (!/^linear-gradient\(/i.test(layer)) return null;
  const open = layer.indexOf("(");
  let depth = 1;
  let cursor = open + 1;
  while (cursor < layer.length && depth > 0) {
    if (layer[cursor] === "(") depth++;
    else if (layer[cursor] === ")") depth--;
    cursor++;
  }
  const parts = splitTopLevel(layer.slice(open + 1, cursor - 1));
  let angle = 180;
  let stopIndex = 0;
  const head = (parts[0] ?? "").trim().toLowerCase();
  const angleMatch = head.match(/^(-?[\d.]+)deg$/);
  const directionMatch = head.match(
    /^to\s+(top|bottom|left|right)(?:\s+(top|bottom|left|right))?$/,
  );
  if (angleMatch) {
    angle = Number(angleMatch[1]);
    stopIndex = 1;
  } else if (directionMatch) {
    const words = [directionMatch[1], directionMatch[2]];
    const vertical = words.find((w) => w === "top" || w === "bottom");
    const horizontal = words.find((w) => w === "left" || w === "right");
    const dx = horizontal === "right" ? 1 : horizontal === "left" ? -1 : 0;
    const dy = vertical === "bottom" ? 1 : vertical === "top" ? -1 : 0;
    angle = (Math.atan2(dx, -dy) * 180) / Math.PI;
    stopIndex = 1;
  }
  const rawStops = parts.slice(stopIndex);
  if (rawStops.length < 2) return null;
  // Comprimento da linha do gradiente CSS na caixa.
  const radians = (angle * Math.PI) / 180;
  const lineLength =
    Math.abs(size.width * Math.sin(radians)) +
    Math.abs(size.height * Math.cos(radians));
  const stops: { position: number | null; alpha: number }[] = [];
  for (const rawStop of rawStops) {
    const match = rawStop
      .trim()
      .match(
        /^([\s\S]+?)(?:\s+(-?[\d.]+)(%|px|rem|em)(?:\s+-?[\d.]+(?:%|px|rem|em))?)?$/,
      );
    if (!match?.[1]) return null;
    const color = styleColor(ctx, match[1].trim());
    if (!color) return null;
    const position =
      match[2] === undefined
        ? null
        : match[3] === "%"
          ? Number(match[2]) / 100
          : lineLength > 0
            ? (Number(match[2]) * (match[3] === "px" ? 1 : 16)) / lineLength
            : null;
    stops.push({ position, alpha: color.a });
  }
  const firstStop = stops[0];
  if (firstStop && firstStop.position === null) firstStop.position = 0;
  const lastStop = stops.at(-1);
  if (lastStop && lastStop.position === null) lastStop.position = 1;
  for (let i = 0; i < stops.length; i++) {
    if (stops[i]?.position !== null) continue;
    let end = i;
    while (end < stops.length && stops[end]?.position === null) end++;
    const from = stops[i - 1]?.position ?? 0;
    const to = stops[end]?.position ?? 1;
    for (let k = i; k < end; k++) {
      const stop = stops[k];
      if (stop)
        stop.position = from + ((to - from) * (k - i + 1)) / (end - i + 1);
    }
  }
  const resolved = stops.map((stop) => ({
    position: Math.min(1, Math.max(0, stop.position ?? 0)),
    alpha: Math.min(1, Math.max(0, stop.alpha)),
  }));
  // Mascara sem fade (alfa cheio em tudo) nao muda o fill.
  if (resolved.every((stop) => stop.alpha >= 1)) return null;
  const first = resolved[0];
  if (first && first.position > 0)
    resolved.unshift({ position: 0, alpha: first.alpha });
  const last = resolved.at(-1);
  if (last && last.position < 1)
    resolved.push({ position: 1, alpha: last.alpha });
  return { angle, stops: resolved };
}

export function backgroundPatternOf(
  ctx: EmitContext,
  styles: Record<string, string>,
  size: Size,
): BackgroundPattern | null {
  const image = styles["background-image"];
  const sizeRaw = styles["background-size"];
  if (!image || !sizeRaw || size.width <= 0 || size.height <= 0) return null;
  // Só camada única de radial-gradient: com camadas múltiplas o
  // gradiente de cima pode ser brilho e remover apagaria desenho.
  const layers = splitTopLevel(image).filter((layer) => layer.trim());
  if (layers.length !== 1) return null;
  const layer = (layers[0] ?? "").trim();
  if (!/^radial-gradient\(/i.test(layer)) return null;

  const sizeTokens = splitSpaces(
    (splitTopLevel(sizeRaw)[0] ?? "").trim().toLowerCase(),
  );
  const stepX = px(sizeTokens[0]);
  const stepY = sizeTokens[1] === undefined ? stepX : px(sizeTokens[1]);
  if (!stepX || !stepY || stepX <= 0 || stepY <= 0) return null;
  // Passo maior que a caixa é gradiente único, não grade.
  if (size.width <= stepX && size.height <= stepY) return null;

  const repeat = (splitTopLevel(styles["background-repeat"] ?? "")[0] ?? "")
    .trim()
    .toLowerCase();
  const repeatX = repeat !== "no-repeat" && repeat !== "repeat-y";
  const repeatY = repeat !== "no-repeat" && repeat !== "repeat-x";
  if (!repeatX && !repeatY) return null;

  const open = layer.indexOf("(");
  let depth = 1;
  let cursor = open + 1;
  while (cursor < layer.length && depth > 0) {
    if (layer[cursor] === "(") depth++;
    else if (layer[cursor] === ")") depth--;
    cursor++;
  }
  const parts = splitTopLevel(layer.slice(open + 1, cursor - 1));
  const head = (parts[0] ?? "").trim().toLowerCase();
  const hasHead =
    /^(circle|ellipse|closest|farthest|at\s)/.test(head) || /\bat\s/.test(head);
  const rawStops = parts.slice(hasHead ? 1 : 0);
  if (rawStops.length < 2 || rawStops.length > 3) return null;
  interface PatternStop {
    color: Rgba;
    positionPx: number | null;
  }
  const stops: PatternStop[] = [];
  for (const rawStop of rawStops) {
    const match = rawStop
      .trim()
      .match(
        /^([\s\S]+?)(?:\s+(-?[\d.]+)(px|rem|em)(?:\s+-?[\d.]+(?:px|rem|em))?)?$/,
      );
    if (!match?.[1]) return null;
    const color = styleColor(ctx, match[1].trim());
    if (!color) return null;
    stops.push({
      color,
      positionPx:
        match[2] === undefined
          ? null
          : Number(match[2]) * (match[3] === "px" ? 1 : 16),
    });
  }
  const first = stops[0];
  const last = stops.at(-1);
  if (!first || !last || first.color.a <= 0 || last.color.a > 0) return null;
  // Raio do ponto: maior posição absoluta entre as paradas
  // visíveis, ou a posição da parada transparente (cor, transp. 1px).
  const visiblePositions = stops
    .filter((stop) => stop.color.a > 0 && stop.positionPx !== null)
    .map((stop) => stop.positionPx as number);
  const dotRadius = visiblePositions.length
    ? Math.max(...visiblePositions)
    : last.positionPx;
  if (
    dotRadius === null ||
    dotRadius <= 0 ||
    dotRadius > Math.min(stepX, stepY) / 2
  )
    return null;

  // Centro dentro do tile: padrão CSS é o centro; `at x y` desloca.
  let atX = stepX / 2;
  let atY = stepY / 2;
  const atMatch = hasHead ? head.match(/\bat\s+([\s\S]+)$/) : null;
  if (atMatch?.[1]) {
    const tokens = splitSpaces(atMatch[1].trim());
    const axis = (token: string | undefined, step: number): number | null => {
      if (token === undefined || token === "center") return step / 2;
      if (token === "left" || token === "top") return 0;
      if (token === "right" || token === "bottom") return step;
      if (token.endsWith("%")) {
        const pct = Number.parseFloat(token);
        return Number.isFinite(pct) ? (step * pct) / 100 : null;
      }
      return px(token);
    };
    const parsedX = axis(tokens[0], stepX);
    const parsedY = axis(tokens[1], stepY);
    if (parsedX === null || parsedY === null) return null;
    atX = parsedX;
    atY = parsedY;
  }
  const positionTokens = splitSpaces(
    (splitTopLevel(styles["background-position"] ?? "")[0] ?? "")
      .trim()
      .toLowerCase(),
  );
  const offsetX = patternAxisOffset(positionTokens[0], size.width, stepX);
  const offsetY = patternAxisOffset(
    positionTokens[1] ?? (positionTokens.length ? "center" : undefined),
    size.height,
    stepY,
  );
  if (offsetX === null || offsetY === null) return null;
  return {
    color: first.color,
    maskFade: patternMaskFadeOf(ctx, styles, size),
    dotRadius,
    stepX,
    stepY,
    firstCenterX: offsetX + atX,
    firstCenterY: offsetY + atY,
    repeatX,
    repeatY,
  };
}

/** Centros dos pontos na caixa, com o teto MAX_PATTERN_DOTS
 *  aplicado por stride inteiro nos dois eixos. */
export function patternDotCenters(
  pattern: BackgroundPattern,
  size: Size,
): { x: number; y: number }[] {
  const axisCenters = (
    first: number,
    step: number,
    box: number,
    repeat: boolean,
  ): number[] => {
    if (!repeat) return [first];
    const centers: number[] = [];
    const start = first + Math.ceil((-pattern.dotRadius - first) / step) * step;
    for (let center = start; center - pattern.dotRadius < box; center += step)
      centers.push(center);
    return centers;
  };
  let xs = axisCenters(
    pattern.firstCenterX,
    pattern.stepX,
    size.width,
    pattern.repeatX,
  );
  let ys = axisCenters(
    pattern.firstCenterY,
    pattern.stepY,
    size.height,
    pattern.repeatY,
  );
  const total = xs.length * ys.length;
  if (total > MAX_PATTERN_DOTS) {
    const stride = Math.ceil(Math.sqrt(total / MAX_PATTERN_DOTS));
    xs = xs.filter((_, index) => index % stride === 0);
    ys = ys.filter((_, index) => index % stride === 0);
  }
  const centers: { x: number; y: number }[] = [];
  for (const y of ys) for (const x of xs) centers.push({ x, y });
  return centers;
}

// ---------------------------------------------------------------------
// Geometria SVG -> comandos de blob (0 fecha, 1 move, 2 linha,
// 3 quadrática, 4 cúbica), pontos f32 little-endian
// ---------------------------------------------------------------------

type Point = [number, number];
type PathCommand = [number, Point[]];

const BEZIER_K = 0.5522847498;

function polylineCommands(points: Point[], close: boolean): PathCommand[] {
  if (!points.length) return [];
  const commands: PathCommand[] = [[1, [points[0] ?? [0, 0]]]];
  for (const point of points.slice(1)) commands.push([2, [point]]);
  if (close) commands.push([0, []]);
  return commands;
}

function ellipseCommands(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
): PathCommand[] {
  // Quatro quadrantes a partir dos pontos cardeais, com a tangente
  // escalada por k em cada controle.
  const cardinals: Point[] = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];
  const at = (cardinal: Point): Point => [
    cx + cardinal[0] * rx,
    cy + cardinal[1] * ry,
  ];
  const tangent = (cardinal: Point): Point => [
    -rx * cardinal[1],
    ry * cardinal[0],
  ];
  const commands: PathCommand[] = [[1, [at(cardinals[0] ?? [1, 0])]]];
  for (let i = 0; i < 4; i++) {
    const from = cardinals[i] ?? [1, 0];
    const to = cardinals[(i + 1) % 4] ?? [1, 0];
    const fromPoint = at(from);
    const toPoint = at(to);
    const fromTangent = tangent(from);
    const toTangent = tangent(to);
    commands.push([
      4,
      [
        [
          fromPoint[0] + BEZIER_K * fromTangent[0],
          fromPoint[1] + BEZIER_K * fromTangent[1],
        ],
        [
          toPoint[0] - BEZIER_K * toTangent[0],
          toPoint[1] - BEZIER_K * toTangent[1],
        ],
        toPoint,
      ],
    ]);
  }
  commands.push([0, []]);
  return commands;
}

// Raio por canto na ordem do CSS: topo-esquerda, topo-direita,
// baixo-direita, baixo-esquerda. Aba do editor (7px 7px 0 0) e
// blockquote (0 8px 8px 0) arredondavam os 4 cantos lendo só o
// primeiro token do shorthand.
export type CornerRadii = readonly [number, number, number, number];

function roundedRectCommands(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number | CornerRadii,
): PathCommand[] {
  const radii: CornerRadii =
    typeof radius === "number" ? [radius, radius, radius, radius] : radius;
  const [topLeft, topRight, bottomRight, bottomLeft] = radii;
  if (radii.every((corner) => corner === 0))
    return polylineCommands(
      [
        [x, y],
        [x + width, y],
        [x + width, y + height],
        [x, y + height],
      ],
      true,
    );
  const right = x + width;
  const bottom = y + height;
  const corner = (
    from: Point,
    control: Point,
    to: Point,
    cornerRadius: number,
  ): PathCommand =>
    cornerRadius === 0
      ? [2, [to]]
      : [
          4,
          [
            [
              from[0] + BEZIER_K * (control[0] - from[0]),
              from[1] + BEZIER_K * (control[1] - from[1]),
            ],
            [
              to[0] + BEZIER_K * (control[0] - to[0]),
              to[1] + BEZIER_K * (control[1] - to[1]),
            ],
            to,
          ],
        ];
  return [
    [1, [[x + topLeft, y]]],
    [2, [[right - topRight, y]]],
    corner([right - topRight, y], [right, y], [right, y + topRight], topRight),
    [2, [[right, bottom - bottomRight]]],
    corner(
      [right, bottom - bottomRight],
      [right, bottom],
      [right - bottomRight, bottom],
      bottomRight,
    ),
    [2, [[x + bottomLeft, bottom]]],
    corner(
      [x + bottomLeft, bottom],
      [x, bottom],
      [x, bottom - bottomLeft],
      bottomLeft,
    ),
    [2, [[x, y + topLeft]]],
    corner([x, y + topLeft], [x, y], [x + topLeft, y], topLeft),
    [0, []],
  ];
}

// Arco SVG (endpoint parametrization) aproximado por cúbicas, sem
// rotação de eixo.
function arcCommands(
  from: Point,
  to: Point,
  radiusXRaw: number,
  radiusYRaw: number,
  largeArc: boolean,
  sweep: boolean,
): PathCommand[] {
  let rx = radiusXRaw;
  let ry = radiusYRaw;
  if (rx === 0 || ry === 0) return [[2, [to]]];
  const halfDx = (from[0] - to[0]) / 2;
  const halfDy = (from[1] - to[1]) / 2;
  const lambda = (halfDx * halfDx) / (rx * rx) + (halfDy * halfDy) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const sign = largeArc === sweep ? -1 : 1;
  const numerator = Math.max(
    0,
    rx * rx * ry * ry - rx * rx * halfDy * halfDy - ry * ry * halfDx * halfDx,
  );
  const denominator = rx * rx * halfDy * halfDy + ry * ry * halfDx * halfDx;
  const factor =
    sign * Math.sqrt(denominator === 0 ? 0 : numerator / denominator);
  const centerX = factor * ((rx * halfDy) / ry) + (from[0] + to[0]) / 2;
  const centerY = factor * ((-ry * halfDx) / rx) + (from[1] + to[1]) / 2;
  const angleBetween = (ux: number, uy: number, vx: number, vy: number) => {
    const dot = ux * vx + uy * vy;
    const norms = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    let angle = Math.acos(Math.max(-1, Math.min(1, dot / (norms || 1))));
    if (ux * vy - uy * vx < 0) angle = -angle;
    return angle;
  };
  const startAngle = angleBetween(
    1,
    0,
    (from[0] - centerX) / rx,
    (from[1] - centerY) / ry,
  );
  let sweepAngle = angleBetween(
    (from[0] - centerX) / rx,
    (from[1] - centerY) / ry,
    (to[0] - centerX) / rx,
    (to[1] - centerY) / ry,
  );
  if (!sweep && sweepAngle > 0) sweepAngle -= 2 * Math.PI;
  if (sweep && sweepAngle < 0) sweepAngle += 2 * Math.PI;
  const segments = Math.max(1, Math.ceil(Math.abs(sweepAngle) / (Math.PI / 2)));
  const step = sweepAngle / segments;
  const k = (4 / 3) * Math.tan(step / 4);
  const commands: PathCommand[] = [];
  let theta = startAngle;
  let current = from;
  for (let segment = 0; segment < segments; segment++) {
    const nextTheta = theta + step;
    const end: Point = [
      centerX + rx * Math.cos(nextTheta),
      centerY + ry * Math.sin(nextTheta),
    ];
    commands.push([
      4,
      [
        [
          current[0] - k * rx * Math.sin(theta),
          current[1] + k * ry * Math.cos(theta),
        ],
        [
          end[0] + k * rx * Math.sin(nextTheta),
          end[1] - k * ry * Math.cos(nextTheta),
        ],
        end,
      ],
    ]);
    theta = nextTheta;
    current = end;
  }
  return commands;
}

// Parser de path SVG (M/L/H/V/C/S/Q/T/A/Z, absoluto e relativo).
// Quadrática e arco viram cúbicas; o resto é direto.
function pathCommands(data: string): PathCommand[] {
  // ".5.5" são dois números em path data (raios de arco colados);
  // token [\d.]+ engolia os dois em NaN e o glifo sumia.
  const tokens =
    data.match(/[MmLlHhVvCcSsQqTtAaZz]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ??
    [];
  const commands: PathCommand[] = [];
  const state = {
    index: 0,
    current: [0, 0] as Point,
    subpathStart: [0, 0] as Point,
    previousControl: null as Point | null,
    previousCommand: "",
  };
  const readNumber = (): number => Number(tokens[state.index++] ?? 0);
  const readPoint = (relative: boolean): Point => {
    const x = readNumber();
    const y = readNumber();
    return relative ? [state.current[0] + x, state.current[1] + y] : [x, y];
  };
  const reflectedControl = (): Point =>
    state.previousControl
      ? [
          2 * state.current[0] - state.previousControl[0],
          2 * state.current[1] - state.previousControl[1],
        ]
      : state.current;
  const quadAsCubic = (control: Point, end: Point): PathCommand => {
    const from = state.current;
    return [
      4,
      [
        [
          from[0] + (2 / 3) * (control[0] - from[0]),
          from[1] + (2 / 3) * (control[1] - from[1]),
        ],
        [
          end[0] + (2 / 3) * (control[0] - end[0]),
          end[1] + (2 / 3) * (control[1] - end[1]),
        ],
        end,
      ],
    ];
  };

  while (state.index < tokens.length) {
    let command = tokens[state.index] ?? "";
    if (/[A-Za-z]/.test(command)) state.index++;
    else
      command =
        state.previousCommand === "M"
          ? "L"
          : state.previousCommand === "m"
            ? "l"
            : state.previousCommand;
    if (!command) break;
    const relative = command === command.toLowerCase();
    // Curvas mantêm o controle anterior pro próximo S/T; os demais
    // comandos o apagam no fim do laço.
    let keepControl = false;
    switch (command.toUpperCase()) {
      case "M": {
        state.current = readPoint(relative);
        state.subpathStart = state.current;
        commands.push([1, [state.current]]);
        state.previousCommand = relative ? "l" : "L";
        continue;
      }
      case "L":
        state.current = readPoint(relative);
        commands.push([2, [state.current]]);
        break;
      case "H": {
        const x = readNumber();
        state.current = [relative ? state.current[0] + x : x, state.current[1]];
        commands.push([2, [state.current]]);
        break;
      }
      case "V": {
        const y = readNumber();
        state.current = [state.current[0], relative ? state.current[1] + y : y];
        commands.push([2, [state.current]]);
        break;
      }
      case "C": {
        const control1 = readPoint(relative);
        const control2 = readPoint(relative);
        state.current = readPoint(relative);
        commands.push([4, [control1, control2, state.current]]);
        state.previousControl = control2;
        keepControl = true;
        break;
      }
      case "S": {
        const control1 = reflectedControl();
        const control2 = readPoint(relative);
        state.current = readPoint(relative);
        commands.push([4, [control1, control2, state.current]]);
        state.previousControl = control2;
        keepControl = true;
        break;
      }
      case "Q": {
        const control = readPoint(relative);
        const end = readPoint(relative);
        commands.push(quadAsCubic(control, end));
        state.current = end;
        state.previousControl = control;
        keepControl = true;
        break;
      }
      case "T": {
        const control = reflectedControl();
        const end = readPoint(relative);
        commands.push(quadAsCubic(control, end));
        state.current = end;
        state.previousControl = control;
        keepControl = true;
        break;
      }
      case "A": {
        const rx = Math.abs(readNumber());
        const ry = Math.abs(readNumber());
        readNumber(); // rotação do eixo: aproximação sem rotação
        const largeArc = readNumber() !== 0;
        const sweep = readNumber() !== 0;
        const end = readPoint(relative);
        commands.push(
          ...arcCommands(state.current, end, rx, ry, largeArc, sweep),
        );
        state.current = end;
        break;
      }
      case "Z":
        commands.push([0, []]);
        state.current = state.subpathStart;
        break;
      default:
        state.index++;
        continue;
    }
    if (!keepControl) state.previousControl = null;
    state.previousCommand = command;
  }
  return commands;
}

function commandsBlob(commands: PathCommand[], scale: number): Uint8Array {
  const bytes: number[] = [];
  const view = new DataView(new ArrayBuffer(4));
  const pushFloat = (value: number): void => {
    view.setFloat32(0, clampFinite(value * scale), true);
    bytes.push(...new Uint8Array(view.buffer));
  };
  for (const [command, points] of commands) {
    bytes.push(command);
    for (const [x, y] of points) {
      pushFloat(x);
      pushFloat(y);
    }
  }
  return Uint8Array.from(bytes);
}

// Rede vetorial (vectorNetworkBlob): cabecalho u32
// vertices/segmentos/regioes; vertice styleID u32 + x/y f32;
// segmento styleID u32 + vertice inicial u32 + handle f32x2 +
// vertice final u32 + handle f32x2 (handle relativo ao vertice);
// regiao palavra (styleID<<1 | nonzero) u32 + loops, cada loop
// contagem u32 + indices de segmento i32. Formato conferido
// contra .fig real: todo VECTOR carrega vectorData, e e dele
// que a instancia deriva o conteudo do simbolo — so com o
// cache fillGeometry o inline renderiza (sol no tablet) e a
// instancia nasce vazia (sol no pc). A rede sai dos mesmos
// comandos finais do fillGeometry, uma regiao com um loop por
// subcaminho.
function vectorNetworkBlob(
  commands: PathCommand[],
  windingRule: "NONZERO" | "ODD",
): Uint8Array {
  const vertices: Point[] = [];
  const segments: {
    start: number;
    startHandle: Point;
    end: number;
    endHandle: Point;
  }[] = [];
  const loops: number[][] = [];
  let loop: number[] = [];
  let loopStart = -1;
  let current = -1;
  const samePoint = (a: Point, b: Point): boolean =>
    Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
  const addVertex = (point: Point): number => {
    vertices.push([clampFinite(point[0]), clampFinite(point[1])]);
    return vertices.length - 1;
  };
  const addSegment = (
    start: number,
    startHandle: Point,
    end: number,
    endHandle: Point,
  ): void => {
    loop.push(segments.length);
    segments.push({ start, startHandle, end, endHandle });
  };
  const finishLoop = (): void => {
    if (loop.length) loops.push(loop);
    loop = [];
    loopStart = -1;
    current = -1;
  };
  for (const [command, points] of commands) {
    if (command === 1) {
      finishLoop();
      const point = points[0];
      if (!point) continue;
      current = addVertex(point);
      loopStart = current;
    } else if (command === 2 || command === 3 || command === 4) {
      const end = points.at(-1);
      if (!end || current < 0) continue;
      const from = vertices[current] ?? [0, 0];
      if (samePoint(from, end) && command === 2) continue;
      const endIndex = addVertex(end);
      let startHandle: Point = [0, 0];
      let endHandle: Point = [0, 0];
      if (command === 3 && points[0]) {
        const control = points[0];
        startHandle = [
          ((control[0] - from[0]) * 2) / 3,
          ((control[1] - from[1]) * 2) / 3,
        ];
        endHandle = [
          ((control[0] - end[0]) * 2) / 3,
          ((control[1] - end[1]) * 2) / 3,
        ];
      } else if (command === 4 && points[0] && points[1]) {
        startHandle = [points[0][0] - from[0], points[0][1] - from[1]];
        endHandle = [points[1][0] - end[0], points[1][1] - end[1]];
      }
      addSegment(current, startHandle, endIndex, endHandle);
      current = endIndex;
    } else if (command === 0) {
      if (current >= 0 && loopStart >= 0 && current !== loopStart) {
        const from = vertices[current] ?? [0, 0];
        const to = vertices[loopStart] ?? [0, 0];
        if (!samePoint(from, to))
          addSegment(current, [0, 0], loopStart, [0, 0]);
      }
      finishLoop();
    }
  }
  finishLoop();
  const regionCount = loops.length ? 1 : 0;
  const size =
    12 +
    vertices.length * 12 +
    segments.length * 28 +
    (regionCount
      ? 8 + loops.reduce((sum, entry) => sum + 4 + entry.length * 4, 0)
      : 0);
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  let offset = 0;
  const putU32 = (value: number): void => {
    view.setUint32(offset, value, true);
    offset += 4;
  };
  const putF32 = (value: number): void => {
    view.setFloat32(offset, clampFinite(value), true);
    offset += 4;
  };
  putU32(vertices.length);
  putU32(segments.length);
  putU32(regionCount);
  for (const [x, y] of vertices) {
    putU32(0);
    putF32(x);
    putF32(y);
  }
  for (const segment of segments) {
    putU32(0);
    putU32(segment.start);
    putF32(segment.startHandle[0]);
    putF32(segment.startHandle[1]);
    putU32(segment.end);
    putF32(segment.endHandle[0]);
    putF32(segment.endHandle[1]);
  }
  if (regionCount) {
    putU32(windingRule === "NONZERO" ? 1 : 0);
    putU32(loops.length);
    for (const entry of loops) {
      putU32(entry.length);
      for (const index of entry) putU32(index);
    }
  }
  return bytes;
}

function svgShapeCommands(node: CaptureNode): PathCommand[] | null {
  const attrs = node.attributes ?? {};
  const num = (value: string | undefined, fallback = 0): number =>
    value === undefined ? fallback : Number(value) || 0;
  switch (node.tag) {
    case "path":
      return attrs.d ? pathCommands(attrs.d) : null;
    case "circle":
      return ellipseCommands(
        num(attrs.cx),
        num(attrs.cy),
        num(attrs.r),
        num(attrs.r),
      );
    case "ellipse":
      return ellipseCommands(
        num(attrs.cx),
        num(attrs.cy),
        num(attrs.rx),
        num(attrs.ry),
      );
    case "rect": {
      const x = num(attrs.x);
      const y = num(attrs.y);
      const width = num(attrs.width);
      const height = num(attrs.height);
      const radius = Math.min(
        num(attrs.rx, num(attrs.ry)),
        width / 2,
        height / 2,
      );
      return roundedRectCommands(x, y, width, height, Math.max(radius, 0));
    }
    case "line":
      return polylineCommands(
        [
          [num(attrs.x1), num(attrs.y1)],
          [num(attrs.x2), num(attrs.y2)],
        ],
        false,
      );
    case "polyline":
    case "polygon": {
      const numbers =
        (attrs.points ?? "").match(/-?[\d.]+/g)?.map(Number) ?? [];
      const points: Point[] = [];
      for (let i = 0; i + 1 < numbers.length; i += 2)
        points.push([numbers[i] ?? 0, numbers[i + 1] ?? 0]);
      return polylineCommands(points, node.tag === "polygon");
    }
    default:
      return null;
  }
}

// A captura guarda a caixa real do atributo ("viewBox"); ler só
// "viewbox" fazia todo ícone escalar 1 e o glifo pousava deslocado
// no tamanho do viewBox dentro de uma caixa menor.
function viewBoxOf(node: CaptureNode): number[] {
  return (node.attributes?.viewBox ?? node.attributes?.viewbox ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
}

const SVG_SHAPE_TAGS = new Set([
  "path",
  "circle",
  "ellipse",
  "rect",
  "line",
  "polyline",
  "polygon",
  "use",
]);

interface Subpath {
  points: Point[];
  closed: boolean;
}

// Achata comandos em polilinhas (cúbica em 12 passos, quadrática
// em 16) pra bounds e expansão de stroke.
function flattenCommands(commands: PathCommand[]): Subpath[] {
  const subpaths: Subpath[] = [];
  let current: Point[] = [];
  let cursor: Point = [0, 0];
  let start: Point = [0, 0];
  const flush = (closed: boolean): void => {
    if (current.length > 1) subpaths.push({ points: current, closed });
    current = [];
  };
  const sampleCurve = (controls: Point[], end: Point, steps: number): void => {
    const from = cursor;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const u = 1 - t;
      if (controls.length === 2) {
        const [c1, c2] = controls as [Point, Point];
        current.push([
          u * u * u * from[0] +
            3 * u * u * t * c1[0] +
            3 * u * t * t * c2[0] +
            t * t * t * end[0],
          u * u * u * from[1] +
            3 * u * u * t * c1[1] +
            3 * u * t * t * c2[1] +
            t * t * t * end[1],
        ]);
      } else {
        const [control] = controls as [Point];
        current.push([
          u * u * from[0] + 2 * u * t * control[0] + t * t * end[0],
          u * u * from[1] + 2 * u * t * control[1] + t * t * end[1],
        ]);
      }
    }
    cursor = end;
  };
  for (const [command, points] of commands) {
    if (command === 1) {
      flush(false);
      cursor = points[0] ?? [0, 0];
      start = cursor;
      current = [cursor];
    } else if (command === 2) {
      cursor = points[0] ?? cursor;
      current.push(cursor);
    } else if (command === 4) {
      const [c1, c2, end] = points as [Point, Point, Point];
      sampleCurve([c1, c2], end, 12);
    } else if (command === 3) {
      const [control, end] = points as [Point, Point];
      sampleCurve([control], end, 16);
    } else if (command === 0) {
      if (
        current.length &&
        (Math.abs(cursor[0] - start[0]) > 1e-9 ||
          Math.abs(cursor[1] - start[1]) > 1e-9)
      )
        current.push(start);
      flush(true);
      cursor = start;
    }
  }
  flush(false);
  return subpaths;
}

function commandsBounds(commands: PathCommand[]): {
  minX: number;
  minY: number;
  width: number;
  height: number;
} | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const subpath of flattenCommands(commands))
    for (const [x, y] of subpath.points) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  if (!Number.isFinite(minX)) return null;
  return { minX, minY, width: maxX - minX, height: maxY - minY };
}

function transformCommands(
  commands: PathCommand[],
  scale: number,
  dx: number,
  dy: number,
): PathCommand[] {
  return commands.map(([command, points]) => [
    command,
    points.map(([x, y]): Point => [x * scale + dx, y * scale + dy]),
  ]);
}

// Tracejado capturado: stroke-dasharray do SVG (computado
// "5px, 4px" ou autoral "5 4"; ímpar repete dobrado, regra do
// SVG) ou border dashed/dotted do HTML. Sem isso a aresta do
// grafo (depende/relaciona) e a borda tracejada saíam sólidas.
export function dashPatternOf(
  styles: Record<string, string>,
  borderWidth: number,
): number[] | null {
  const raw = styles["stroke-dasharray"]?.trim().toLowerCase();
  if (raw && raw !== "none" && !raw.includes("%")) {
    const values = raw
      .split(/[\s,]+/)
      .filter(Boolean)
      .map((part) => Number.parseFloat(part));
    if (
      values.length > 0 &&
      values.every((value) => Number.isFinite(value) && value >= 0) &&
      values.some((value) => value > 0)
    )
      return values.length % 2 === 1 ? [...values, ...values] : values;
  }
  const borderStyle = styles["border-style"]?.trim().toLowerCase();
  if (borderWidth > 0 && borderStyle === "dashed")
    return [borderWidth * 3, borderWidth * 2];
  if (borderWidth > 0 && borderStyle === "dotted")
    return [0.01, borderWidth * 2];
  return null;
}

function dashOffsetOf(styles: Record<string, string>): number {
  const offset = Number.parseFloat(styles["stroke-dashoffset"] ?? "");
  return Number.isFinite(offset) ? offset : 0;
}

// Recorta a linha central nos intervalos "acesos" do padrão, por
// comprimento de arco: o stroke-only vira fillGeometry sem
// stroke, então dashPattern sozinho não tracejaria nada no
// Figma — quem traceja é a geometria recortada aqui.
function dashedCenterline(
  commands: PathCommand[],
  pattern: number[],
  offset: number,
): PathCommand[] {
  const cycle = pattern.reduce((sum, value) => sum + value, 0);
  if (!(cycle > 0)) return commands;
  const result: PathCommand[] = [];
  for (const subpath of flattenCommands(commands)) {
    const points = subpath.closed
      ? [...subpath.points, subpath.points[0] as Point]
      : subpath.points;
    if (points.length < 2) continue;
    // Fase inicial: dashoffset desloca o padrão pra trás.
    let phase = ((offset % cycle) + cycle) % cycle;
    let index = 0;
    while (phase >= (pattern[index] as number)) {
      phase -= pattern[index] as number;
      index = (index + 1) % pattern.length;
    }
    let remaining = (pattern[index] as number) - phase;
    let dash: Point[] | null = index % 2 === 0 ? [points[0] as Point] : null;
    const flushDash = (end: Point, tangent: Point): void => {
      if (!dash) return;
      if (dash.length === 1)
        dash.push([
          (dash[0] as Point)[0] + tangent[0] * 0.01,
          (dash[0] as Point)[1] + tangent[1] * 0.01,
        ]);
      else if (
        Math.hypot(
          end[0] - (dash[dash.length - 1] as Point)[0],
          end[1] - (dash[dash.length - 1] as Point)[1],
        ) > 1e-9
      )
        dash.push(end);
      result.push(...polylineCommands(dash, false));
      dash = null;
    };
    for (let i = 1; i < points.length; i++) {
      let from = points[i - 1] as Point;
      const to = points[i] as Point;
      let segment = Math.hypot(to[0] - from[0], to[1] - from[1]);
      while (segment > 1e-9) {
        const step = Math.min(segment, remaining);
        const at: Point = [
          from[0] + ((to[0] - from[0]) * step) / segment,
          from[1] + ((to[1] - from[1]) * step) / segment,
        ];
        if (dash && step === segment) dash.push(to);
        from = at;
        segment -= step;
        remaining -= step;
        if (remaining <= 1e-9) {
          const length = Math.hypot(to[0] - at[0], to[1] - at[1]) || 1;
          flushDash(at, [(to[0] - at[0]) / length, (to[1] - at[1]) / length]);
          index = (index + 1) % pattern.length;
          remaining = pattern[index] as number;
          if (index % 2 === 0) dash = [at];
        }
      }
    }
    const last = points[points.length - 1] as Point;
    const previous = points[points.length - 2] as Point;
    const length =
      Math.hypot(last[0] - previous[0], last[1] - previous[1]) || 1;
    flushDash(last, [
      (last[0] - previous[0]) / length,
      (last[1] - previous[1]) / length,
    ]);
  }
  return result;
}

// strokeGeometry no formato é o contorno expandido do stroke, não
// a linha central: linha central ali renderizava quadrado vazio.
// Expande aqui, com cap/join redondos por padrão como os conjuntos
// de ícones usam.
function strokeOutlineCommands(
  commands: PathCommand[],
  width: number,
  lineCap: string,
  lineJoin: string,
): PathCommand[] {
  const half = width / 2;
  if (!(half > 0)) return [];
  const outline: PathCommand[] = [];
  const segmentNormal = (a: Point, b: Point): Point => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy) || 1;
    return [-dy / length, dx / length];
  };
  const appendArc = (
    center: Point,
    fromNormal: Point,
    toNormal: Point,
    into: Point[],
    via?: Point,
  ): void => {
    const startAngle = Math.atan2(fromNormal[1], fromNormal[0]);
    let delta = Math.atan2(toNormal[1], toNormal[0]) - startAngle;
    while (delta > Math.PI) delta -= 2 * Math.PI;
    while (delta < -Math.PI) delta += 2 * Math.PI;
    // Cap redondo: de normal a -normal o sinal e ambiguo; sem
    // via o arco ia pra dentro do segmento e auto-intersectava
    // (raios curtos do sol lucide sumiam). Via = tangente pra fora.
    if (via && Math.abs(Math.abs(delta) - Math.PI) < 1e-9) {
      const cross = fromNormal[0] * via[1] - fromNormal[1] * via[0];
      delta = cross >= 0 ? Math.PI : -Math.PI;
    }
    const steps = Math.max(2, Math.ceil(Math.abs(delta) / (Math.PI / 6)));
    for (let i = 1; i <= steps; i++) {
      const angle = startAngle + (delta * i) / steps;
      into.push([
        center[0] + half * Math.cos(angle),
        center[1] + half * Math.sin(angle),
      ]);
    }
  };
  // Um lado do contorno: desloca cada vértice pela normal média
  // dos segmentos vizinhos, com join miter/bevel/redondo.
  const offsetSide = (
    points: Point[],
    closed: boolean,
    side: 1 | -1,
  ): Point[] => {
    const result: Point[] = [];
    const count = points.length;
    const normalAt = (segment: number): Point => {
      const a = points[segment] as Point;
      const b = points[(segment + 1) % count] as Point;
      const normal = segmentNormal(a, b);
      return [normal[0] * side, normal[1] * side];
    };
    const vertexCount = closed ? count - 1 : count;
    for (let i = 0; i < vertexCount; i++) {
      const point = points[i] as Point;
      const hasPrevious = closed || i > 0;
      const hasNext = closed || i < count - 1;
      if (hasPrevious && hasNext) {
        const previousNormal = normalAt(
          closed ? (i - 1 + vertexCount) % vertexCount : i - 1,
        );
        const nextNormal = normalAt(closed ? i % vertexCount : i);
        if (lineJoin === "miter") {
          const mx = previousNormal[0] + nextNormal[0];
          const my = previousNormal[1] + nextNormal[1];
          const denominator =
            1 +
            previousNormal[0] * nextNormal[0] +
            previousNormal[1] * nextNormal[1];
          if (Math.abs(denominator) > 0.2) {
            result.push([
              point[0] + (half * mx) / denominator,
              point[1] + (half * my) / denominator,
            ]);
            continue;
          }
        }
        result.push([
          point[0] + half * previousNormal[0],
          point[1] + half * previousNormal[1],
        ]);
        if (lineJoin !== "bevel")
          appendArc(point, previousNormal, nextNormal, result);
        else
          result.push([
            point[0] + half * nextNormal[0],
            point[1] + half * nextNormal[1],
          ]);
      } else if (hasNext) {
        const normal = normalAt(i);
        result.push([point[0] + half * normal[0], point[1] + half * normal[1]]);
      } else if (hasPrevious) {
        const normal = normalAt(i - 1);
        result.push([point[0] + half * normal[0], point[1] + half * normal[1]]);
      }
    }
    return result;
  };
  const signedArea = (points: Point[]): number => {
    let area = 0;
    for (let i = 0; i < points.length; i++) {
      const [x1, y1] = points[i] as Point;
      const [x2, y2] = points[(i + 1) % points.length] as Point;
      area += x1 * y2 - x2 * y1;
    }
    return area / 2;
  };
  // Cap quadrado: estende as duas pontas do polígono na tangente.
  const squareCap = (
    polygon: Point[],
    oppositePoint: Point,
    tangent: Point,
  ): void => {
    const last = polygon[polygon.length - 1] as Point;
    polygon.push([last[0] + half * tangent[0], last[1] + half * tangent[1]]);
    polygon.push([
      oppositePoint[0] + half * tangent[0],
      oppositePoint[1] + half * tangent[1],
    ]);
  };

  for (const subpath of flattenCommands(commands)) {
    const points = subpath.points.filter(
      (point, i) =>
        i === 0 ||
        Math.hypot(
          point[0] - (subpath.points[i - 1]?.[0] ?? 0),
          point[1] - (subpath.points[i - 1]?.[1] ?? 0),
        ) > 1e-9,
    );
    if (points.length < 2) continue;
    const left = offsetSide(points, subpath.closed, 1);
    const right = offsetSide(points, subpath.closed, -1);
    if (subpath.closed) {
      // Anel externo e interno com winding oposto: o buraco segue
      // buraco sob NONZERO.
      const outer = signedArea(left) >= signedArea(right) ? left : right;
      const inner = outer === left ? right : left;
      outline.push(...polylineCommands(outer, true));
      outline.push(...polylineCommands([...inner].reverse(), true));
      continue;
    }
    const polygon: Point[] = [...left];
    const startPoint = points[0] as Point;
    const endPoint = points[points.length - 1] as Point;
    if (lineCap === "round") {
      const endNormal = segmentNormal(
        points[points.length - 2] as Point,
        endPoint,
      );
      appendArc(endPoint, endNormal, [-endNormal[0], -endNormal[1]], polygon, [
        endNormal[1],
        -endNormal[0],
      ]);
    } else if (lineCap === "square") {
      const normal = segmentNormal(
        points[points.length - 2] as Point,
        endPoint,
      );
      squareCap(polygon, right[right.length - 1] as Point, [
        normal[1],
        -normal[0],
      ]);
    }
    polygon.push(...[...right].reverse());
    if (lineCap === "round") {
      const startNormal = segmentNormal(startPoint, points[1] as Point);
      appendArc(
        startPoint,
        [-startNormal[0], -startNormal[1]],
        startNormal,
        polygon,
        [-startNormal[1], startNormal[0]],
      );
    } else if (lineCap === "square") {
      const normal = segmentNormal(startPoint, points[1] as Point);
      squareCap(polygon, left[0] as Point, [-normal[1], normal[0]]);
    }
    outline.push(...polylineCommands(polygon, true));
  }
  return outline;
}

// ---------------------------------------------------------------------
// Primitivas de nó e de caixa
// ---------------------------------------------------------------------

function clampFinite(value: number, fallback = 0): number {
  return Number.isFinite(value)
    ? Math.max(-1e6, Math.min(1e6, value))
    : fallback;
}

const guidOf = (sessionID: number, localID: number): FigGuidParts => ({
  sessionID,
  localID,
});

const translationMatrix = (x: number, y: number): FigTransform => ({
  m00: 1,
  m01: 0,
  m02: clampFinite(x),
  m10: 0,
  m11: 1,
  m12: clampFinite(y),
});

// Posição entre irmãos: string ordenável de largura fixa em base 94
// a partir de '!'; ordena como o inteiro que representa.
function siblingPosition(index: number): string {
  const chars = [33, 33, 33, 33];
  let remaining = index;
  for (let slot = 3; slot >= 0; slot--) {
    chars[slot] = 33 + (remaining % 94);
    remaining = Math.floor(remaining / 94);
  }
  return String.fromCharCode(...chars);
}

function nodeName(node: CaptureNode): string {
  const id = node.id ? `#${node.id}` : "";
  // Classes lib-* são sintéticas da emissão (handlers de biblioteca),
  // não classes do DOM: fora do nome, que espelha o seletor capturado.
  const domClasses = node.classes.filter((c) => !c.startsWith("lib-"));
  const classes = domClasses.length ? `.${domClasses.join(".")}` : "";
  return `${node.tag}${id}${classes}`;
}

// Divide por espaços no nível de topo (parênteses protegem o
// conteúdo de calc()/minmax()/repeat()).
function splitSpaces(text: string): string[] {
  const parts: string[] = [];
  let current = "";
  let depth = 0;
  for (const char of text) {
    if (char === "(") depth++;
    else if (char === ")") depth--;
    if (/\s/.test(char) && depth === 0) {
      if (current) parts.push(current);
      current = "";
    } else current += char;
  }
  if (current) parts.push(current);
  return parts;
}

// Expande shorthand de 1-4 valores na ordem topo/direita/baixo/esquerda.
function expandShorthand<T>(values: T[]): (T | undefined)[] {
  if (values.length === 1) return [values[0], values[0], values[0], values[0]];
  if (values.length === 2) return [values[0], values[1], values[0], values[1]];
  if (values.length === 3) return [values[0], values[1], values[2], values[1]];
  return [values[0], values[1], values[2], values[3]];
}

const SIDES = ["top", "right", "bottom", "left"] as const;
type Side = (typeof SIDES)[number];

function paddingSide(node: CaptureNode, side: Side, base = 0): number {
  const direct = px(node.styles[`padding-${side}`], { base });
  if (direct !== null) return direct;
  const parts = splitSpaces(node.styles.padding ?? "").map((part) =>
    px(part, { base }),
  );
  if (parts.some((part) => part === null)) return 0;
  if (!parts.length || parts.length > 4) return 0;
  return expandShorthand(parts as number[])[SIDES.indexOf(side)] ?? 0;
}

interface Margins {
  top: number;
  right: number;
  bottom: number;
  left: number;
  autoLeft: boolean;
  autoRight: boolean;
  autoTop: boolean;
}

// Margem dos 4 lados; auto vira flag (centra no block, empurra no flex).
function marginsOf(node: CaptureNode, base: number): Margins {
  const shorthand = expandShorthand(splitSpaces(node.styles.margin ?? ""));
  const raw = SIDES.map((side, index) => {
    const direct = node.styles[`margin-${side}`];
    return direct !== undefined ? direct : shorthand[index];
  });
  const amount = (value: string | undefined): number =>
    value === undefined || value.trim() === "auto"
      ? 0
      : (px(value, { base }) ?? 0);
  return {
    top: amount(raw[0]),
    right: amount(raw[1]),
    bottom: amount(raw[2]),
    left: amount(raw[3]),
    autoLeft: raw[3]?.trim() === "auto",
    autoRight: raw[1]?.trim() === "auto",
    autoTop: raw[0]?.trim() === "auto",
  };
}

// Borda por lado: o computed style entrega border-width/style/
// color como lista topo/direita/baixo/esquerda ("0px 0px 1px" /
// "none none solid" pro border-bottom do header) e a cascata sem
// navegador entrega os longhands border-<lado>-*. Ler só o
// primeiro token fazia border-bottom sumir e border-top virar
// borda nos 4 lados. Longhand do lado vence a lista genérica.
export interface BorderSide {
  side: Side;
  width: number;
  style: string;
  colorRaw: string | undefined;
}

export function borderSidesOf(styles: Record<string, string>): BorderSide[] {
  const widths = expandShorthand(splitSpaces(styles["border-width"] ?? ""));
  const borderStyles = expandShorthand(
    splitSpaces(styles["border-style"] ?? ""),
  );
  const colors = expandShorthand(splitSpaces(styles["border-color"] ?? ""));
  const keywordWidth = (value: string | undefined): number | null =>
    value === "thin"
      ? 1
      : value === "medium"
        ? 3
        : value === "thick"
          ? 5
          : px(value);
  return SIDES.flatMap((side, index) => {
    const width =
      keywordWidth(styles[`border-${side}-width`] ?? widths[index]) ?? 0;
    const style = (styles[`border-${side}-style`] ?? borderStyles[index] ?? "")
      .trim()
      .toLowerCase();
    if (width <= 0 || !style || style === "none" || style === "hidden")
      return [];
    return [
      {
        side,
        width,
        style,
        colorRaw: styles[`border-${side}-color`] ?? colors[index],
      },
    ];
  });
}

// Uniforme = 4 lados visíveis com mesma largura/estilo/cor: aí o
// stroke do frame representa. Qualquer outro caso (um lado só,
// cores/larguras diferentes) vira faixa sintética por lado.
function uniformBorder(sides: BorderSide[]): BorderSide | null {
  if (sides.length !== 4) return null;
  const [first] = sides;
  if (!first) return null;
  const same = sides.every(
    (side) =>
      side.width === first.width &&
      side.style === first.style &&
      (side.colorRaw ?? "").trim().toLowerCase() ===
        (first.colorRaw ?? "").trim().toLowerCase(),
  );
  return same ? first : null;
}

function borderTotals(node: CaptureNode): {
  horizontal: number;
  vertical: number;
} {
  const sides = borderSidesOf(node.styles);
  const widthOf = (side: Side): number =>
    sides.find((entry) => entry.side === side)?.width ?? 0;
  return {
    horizontal: widthOf("left") + widthOf("right"),
    vertical: widthOf("top") + widthOf("bottom"),
  };
}

// ---------------------------------------------------------------------
// Texto: folha, runs inline mesclados e fonte
// ---------------------------------------------------------------------

const TEXT_TAGS = new Set(
  "p span a h1 h2 h3 h4 h5 h6 li td th label button summary strong em output figcaption small code".split(
    " ",
  ),
);
const NON_TEXT_TAGS = new Set(
  "img input textarea select canvas svg path circle ellipse rect line polyline polygon br hr iframe video audio ::before ::after".split(
    " ",
  ),
);

function isTextLeaf(node: CaptureNode): boolean {
  if (node.children.length !== 0 || !node.text) return false;
  if (TEXT_TAGS.has(node.tag)) return true;
  // Folha com texto fora da lista (div de título, dd, option...)
  // também é texto: virar FRAME apagava o conteúdo no .fig.
  return !NON_TEXT_TAGS.has(node.tag);
}

// Texto inline misto (título com span colorido, parágrafo com
// strong/a): um TEXT só com runs. Emitir cada span como TEXT
// absoluto separado sobrepunha os pedaços no Figma real — o
// retângulo de span inline multilinha é a união das linhas e a
// métrica da fonte quebra diferente da do navegador. Um TEXT com
// characterStyleIDs deixa o Figma quebrar como um parágrafo só.
interface TextRun {
  text: string;
  node: CaptureNode;
}

const INLINE_RUN_TAGS = new Set(
  "span a strong em code small b i u s mark sub sup time abbr cite label".split(
    " ",
  ),
);
const MERGED_TEXT_TAGS = new Set(
  "h1 h2 h3 h4 h5 h6 p li td th label button a span div summary figcaption blockquote dt dd".split(
    " ",
  ),
);

function hasOwnBoxPaint(node: CaptureNode): boolean {
  const background = node.styles["background-color"]?.trim().toLowerCase();
  if (
    background &&
    background !== "transparent" &&
    background !== "rgba(0, 0, 0, 0)"
  )
    return true;
  return borderSidesOf(node.styles).length > 0;
}

function collectTextRuns(node: CaptureNode): TextRun[] | null {
  if (!MERGED_TEXT_TAGS.has(node.tag) || node.children.length === 0)
    return null;
  if (node.component) return null;
  // Flex/grid com filhos block é layout, não parágrafo: fundir
  // apagava o espaçamento e a caixa do pai.
  if (/flex|grid/.test(node.styles.display ?? "")) return null;
  const runs: TextRun[] = [];
  if (node.text?.trim()) runs.push({ text: node.text, node });
  const walk = (child: CaptureNode): boolean => {
    if (child.hidden) return true;
    // <br> e quebra intencional (hard break de markdown na
    // previa idem): run de quebra explicita. Sem ele o paragrafo
    // nao fundia ou fundia com espaco e a quebra sumia na troca
    // de idioma (revisao Akane, 2026-12-28).
    if (child.tag === "br") {
      runs.push({ text: "\n", node: child });
      return true;
    }
    if (!INLINE_RUN_TAGS.has(child.tag) || hasOwnBoxPaint(child)) return false;
    const display = child.styles.display;
    if (display && !/^(inline|inline-block|contents)$/.test(display))
      return false;
    if (child.text) runs.push({ text: child.text, node: child });
    return child.children.every(walk);
  };
  if (!node.children.every(walk)) return null;
  const visible = runs.filter((run) => run.text.trim().length > 0);
  return visible.length > 1 ? visible : null;
}

interface JoinedRuns {
  characters: string;
  ranges: { start: number; end: number; run: TextRun }[];
}

function joinTextRuns(runs: TextRun[]): JoinedRuns {
  let characters = "";
  const ranges: JoinedRuns["ranges"] = [];
  for (const run of runs) {
    const text = run.text.replaceAll("\0", "");
    if (!text) continue;
    if (
      characters &&
      !/\s$/.test(characters) &&
      !/^[\s.,;:!?%)\]]/.test(text)
    ) {
      // Espaço só quando a captura mostra separação: runs adjacentes
      // (logo "bruno"+"srz") não ganham espaço.
      const previous = ranges.at(-1)?.run.node.rect;
      const current = run.node.rect;
      // Run que começa abaixo do fim do anterior é linha nova
      // capturada (span azul do hero na última linha): \n explícito,
      // senão o Figma requebra com a métrica dele e inventa linha.
      // O rect do run multilinha é a união das linhas, então linha
      // nova é current.y perto do fundo do anterior, não só abaixo
      // do topo.
      const newLine =
        previous !== undefined &&
        current !== undefined &&
        current.y > previous.y + previous.height * 0.6 &&
        current.x < previous.x + previous.width * 0.25;
      const separated =
        !previous ||
        !current ||
        current.x > previous.x + previous.width + 2 ||
        current.y > previous.y + 2;
      if (newLine) characters += "\n";
      else if (separated) characters += " ";
    }
    const start = characters.length;
    characters += text;
    ranges.push({ start, end: characters.length, run });
  }
  return { characters, ranges };
}

// A pilha do CSS não é a fonte do Figma: nome genérico/de sistema
// vira "fonte ausente" em quem abre. Pula genérica, de sistema e de
// emoji, usa a primeira fonte real da pilha; se só há genérica/de
// sistema, mapeia pra equivalente do Google Fonts, que o Figma tem.
function fontTable(groups: Record<string, string[]>): Map<string, string> {
  const table = new Map<string, string>();
  for (const [replacement, names] of Object.entries(groups))
    for (const name of names) table.set(name, replacement);
  return table;
}

const GENERIC_FONTS = fontTable({
  Inter: [
    "sans-serif",
    "system-ui",
    "ui-sans-serif",
    "ui-rounded",
    "emoji",
    "math",
    "fangsong",
  ],
  Lora: ["serif", "ui-serif"],
  "Roboto Mono": ["monospace", "ui-monospace"],
  Caveat: ["cursive"],
  "Archivo Black": ["fantasy"],
});

// Fonte de sistema nomeada não existe no Figma de outra máquina;
// equivalente do Google, métrica quando existe. JetBrains Mono
// também não está na biblioteca do Figma: Roboto Mono substitui.
const SYSTEM_FONTS = fontTable({
  Inter: [
    "-apple-system",
    "blinkmacsystemfont",
    "segoe ui",
    "segoe wpc",
    "helvetica neue",
    "helveticaneue-light",
    "helvetica neue light",
    "ubuntu",
    "droid sans",
    "helvetica",
    "tahoma",
    "verdana",
    "trebuchet ms",
    "apple color emoji",
    "segoe ui emoji",
    "segoe ui symbol",
    "noto color emoji",
    "dejavu sans",
  ],
  "Roboto Mono": [
    "jetbrains mono",
    "sfmono-regular",
    "sf mono",
    "menlo",
    "monaco",
    "consolas",
    "dejavu sans mono",
  ],
  Arimo: ["arial", "arial narrow", "liberation sans"],
  Tinos: ["times new roman", "times", "liberation serif"],
  Lora: ["georgia", "dejavu serif"],
  Cousine: ["courier new", "courier", "liberation mono"],
});

export function resolveFamily(stack: string | undefined): string {
  let fallback: string | undefined;
  for (const part of splitTopLevel(stack ?? "")) {
    const name = part
      .trim()
      .replace(/^["']|["']$/g, "")
      .trim();
    if (!name || /^(var|env)\(/i.test(name)) continue;
    const key = name.toLowerCase();
    if (["inherit", "initial", "unset", "revert"].includes(key)) continue;
    const replacement = GENERIC_FONTS.get(key) ?? SYSTEM_FONTS.get(key);
    if (replacement) {
      // Genérica/de sistema só vira a fonte se nenhuma real aparecer
      // depois; a primeira reserva manda (ui-monospace antes de
      // monospace = mono, não sans).
      fallback ??= replacement;
      continue;
    }
    return name;
  }
  return fallback ?? "Inter";
}

interface FontChoice {
  family: string;
  style: string;
  size: number;
}

// Roboto Mono não tem Semi Bold no Figma: mandar o estilo gera
// fonte ausente com métrica de fallback (36 itens na importação).
// Bold mantém o avanço. Toda troca de família passa por aqui.
function figmaFontStyle(family: string, style: string): string {
  return family === "Roboto Mono" && style === "Semi Bold" ? "Bold" : style;
}

function fontOf(node: CaptureNode): FontChoice {
  const family = resolveFamily(node.styles["font-family"]);
  const weight = node.styles["font-weight"] ?? "";
  let style =
    weight === "bold" || Number(weight) >= 700
      ? "Bold"
      : Number(weight) >= 600
        ? "Semi Bold"
        : Number(weight) >= 500
          ? "Medium"
          : "Regular";
  style = figmaFontStyle(family, style);
  return { family, style, size: px(node.styles["font-size"]) ?? 16 };
}

// Largura estimada do texto por caractere: decide quebra de linha
// sem navegador e a folga de auto-width na emissão.
function estimatedTextWidth(node: CaptureNode, text: string): number {
  const font = fontOf(node);
  const mono = /mono|code|courier/i.test(font.family);
  const tracking =
    px(node.styles["letter-spacing"], { fontSize: font.size }) ?? 0;
  let total = 0;
  for (const char of text) {
    let factor: number;
    if (mono) factor = 0.6;
    else if (char === " ") factor = 0.28;
    else if ("ilj.,:;'|!()[]".includes(char)) factor = 0.3;
    else if ("mwMW@".includes(char)) factor = 0.88;
    else if (char >= "A" && char <= "Z") factor = 0.68;
    else if (char >= "0" && char <= "9") factor = 0.56;
    else if (char === "-") factor = 0.36;
    else factor = 0.52;
    total += factor * font.size + tracking;
  }
  if (font.style === "Bold" || font.style === "Semi Bold") total *= 1.03;
  if (node.styles["text-transform"] === "uppercase") total *= 1.08;
  return total;
}

function lineHeightOf(node: CaptureNode): number {
  const font = fontOf(node);
  const declared = px(node.styles["line-height"], { fontSize: font.size });
  if (declared !== null && declared > 0)
    return declared < 4 ? declared * font.size : declared;
  return font.size * 1.4;
}

// Linhas do texto quebrando por palavra na largura dada.
function wrappedLineCount(
  node: CaptureNode,
  text: string,
  width: number,
): number {
  if (node.styles["white-space"] === "nowrap") return 1;
  let lines = 0;
  for (const paragraph of text.split("\n")) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines++;
      continue;
    }
    let currentWidth = 0;
    lines++;
    for (const word of words) {
      const wordWidth = estimatedTextWidth(node, word);
      const spaceWidth = currentWidth > 0 ? estimatedTextWidth(node, " ") : 0;
      if (currentWidth > 0 && currentWidth + spaceWidth + wordWidth > width) {
        lines++;
        currentWidth = wordWidth;
      } else currentWidth += spaceWidth + wordWidth;
    }
  }
  return Math.max(1, lines);
}

// Filhos efetivos: texto direto de nó misto (label + input, botão +
// svg) vira span sintético, senão some no .fig.
function effectiveChildren(node: CaptureNode): CaptureNode[] {
  const children = [...node.children];
  // Gráfico/grafo reconhecido com bitmap capturado: o texto extraído
  // é conteúdo do papel, não desenho — como span ele comprimia os
  // rótulos sobre a caixa vazia. O bitmap já traz barras e rótulos.
  const recognizedChart =
    (node.attributes?.["data-briefingjs-reconhecido"] === "grafico" ||
      node.attributes?.["data-briefingjs-reconhecido"] === "grafo") &&
    Boolean(node.image);
  // Com raster, os filhos capturados (barras, rótulos, caption) são
  // o mesmo desenho: emitir os dois pintava barras fantasma
  // deslocadas atrás das do bitmap no Figma real.
  if (recognizedChart) return [];
  // Controle nativo: o valor (range/checkbox/radio) não é texto
  // desenhado — como span ele virava número fantasma no slider.
  const nativeControl =
    node.tag === "input" &&
    ["range", "checkbox", "radio", "file", "color"].includes(
      (node.attributes?.type ?? "").toLowerCase(),
    );
  if (
    !node.text ||
    node.tag === "img" ||
    isTextLeaf(node) ||
    recognizedChart ||
    nativeControl
  )
    return children;
  const inherited: Record<string, string> = {};
  for (const prop of [
    "color",
    "font-family",
    "font-size",
    "font-weight",
    "font-style",
    "line-height",
    "letter-spacing",
    "text-align",
    "text-transform",
    "white-space",
  ]) {
    const value = node.styles[prop];
    if (value) inherited[prop] = value;
  }
  // Retângulo do texto direto: sem ele o span nascia no padding do
  // pai e o ::before em fluxo pintava por cima do texto. Pseudo
  // antes desloca pelo tamanho + gap; flex/grid centrado centra na
  // caixa de conteúdo.
  const parentRect = node.rect;
  const pseudoBefore = children.find(
    (child) => child.tag === "::before" && !child.hidden && child.rect,
  );
  const gapPx =
    px(
      node.styles["column-gap"] ??
        splitSpaces(node.styles.gap ?? "")[1] ??
        splitSpaces(node.styles.gap ?? "")[0],
    ) ?? 0;
  const padLeft = paddingSide(node, "left", parentRect?.width ?? 0);
  const padRight = paddingSide(node, "right", parentRect?.width ?? 0);
  const padTop = paddingSide(node, "top", parentRect?.width ?? 0);
  const padBottom = paddingSide(node, "bottom", parentRect?.width ?? 0);
  const textWidth = estimatedTextWidth(node, node.text);
  const textHeight = lineHeightOf(node);
  const flexRowParent =
    /^(inline-)?flex$/.test(node.styles.display ?? "") &&
    node.styles["flex-direction"] !== "column" &&
    node.styles["flex-direction"] !== "column-reverse";
  const gridCenterParent =
    /^(inline-)?grid$/.test(node.styles.display ?? "") &&
    (node.styles["place-items"]?.includes("center") ||
      (node.styles["align-items"] === "center" &&
        (node.styles["justify-items"] === "center" ||
          node.styles["justify-content"] === "center")));
  const syntheticRect = parentRect
    ? {
        x:
          parentRect.x +
          padLeft +
          (pseudoBefore?.rect
            ? pseudoBefore.rect.width + gapPx
            : gridCenterParent
              ? Math.max(
                  0,
                  (parentRect.width - padLeft - padRight - textWidth) / 2,
                )
              : 0),
        y:
          parentRect.y +
          ((flexRowParent && node.styles["align-items"] === "center") ||
          gridCenterParent
            ? Math.max(padTop, (parentRect.height - textHeight) / 2)
            : padTop),
        width: Math.min(
          textWidth,
          Math.max(1, parentRect.width - padLeft - padRight),
        ),
        height: Math.min(
          textHeight,
          Math.max(1, parentRect.height - padTop - padBottom),
        ),
      }
    : undefined;
  const syntheticSpan: CaptureNode = {
    tag: "span",
    classes: [],
    styles: { ...inherited, display: "inline" },
    ...(syntheticRect ? { rect: syntheticRect } : {}),
    // A cor herdada carrega a evidência de constante entre temas:
    // sem isso o span sintético ligava no token do outro mode e
    // sumia no mode da tela.
    ...(node.constantColors?.includes("color")
      ? { constantColors: ["color"] }
      : {}),
    text: node.text,
    children: [],
  };
  // ::before é o primeiro item em fluxo: o texto vem depois dele.
  const pseudoIndex = pseudoBefore ? children.indexOf(pseudoBefore) : -1;
  children.splice(pseudoIndex + 1, 0, syntheticSpan);
  return children;
}

const INLINE_TAGS = new Set(
  "span a strong em code small label abbr cite mark sub sup time b i u s".split(
    " ",
  ),
);

function isInline(node: CaptureNode): boolean {
  const display = node.styles.display;
  if (display) return display.startsWith("inline");
  return INLINE_TAGS.has(node.tag);
}

function isAbsolute(node: CaptureNode): boolean {
  return (
    node.styles.position === "absolute" || node.styles.position === "fixed"
  );
}

// position sticky/fixed do CSS e comportamento na rolagem, nao
// so geometria inicial: sem scrollBehavior o prototipo rola o
// cabecalho sticky pra fora da apresentacao e os controles
// dele (tema, idioma) ficam inclicaveis depois de rolar ate
// uma secao (Figma real 2026-12-29). Generico: vale pra
// qualquer elemento sticky/fixed de qualquer site.
function scrollBehaviorOf(node: CaptureNode): FigNodeChange["scrollBehavior"] {
  const position = (node.styles.position ?? "").trim().toLowerCase();
  if (position === "sticky") return "STICKY_SCROLLS";
  if (position === "fixed") return "FIXED_WHEN_CHILD_OF_SCROLLING_FRAME";
  return undefined;
}

// Ordem de pintura entre irmãos, simplificada: z-index explícito em
// elemento posicionado vence; o resto mantém a ordem do DOM em 0.
function paintOrderKey(node: CaptureNode): number {
  const z = Number(node.styles["z-index"]);
  if (!Number.isFinite(z)) return 0;
  const positioned =
    node.styles.position !== undefined && node.styles.position !== "static";
  return positioned ? z : 0;
}

// ---------------------------------------------------------------------
// Layout: caixa de cada nó (largura, altura, posição dos filhos),
// com ou sem retângulo do navegador. Com retângulo, ele manda. Sem,
// block/flex/grid/inline de verdade, margem (auto centra),
// padding/borda, oculto e absoluto fora do fluxo.
// ---------------------------------------------------------------------

interface Size {
  width: number;
  height: number;
}

interface PlacedChild {
  node: CaptureNode;
  x: number;
  y: number;
  box: Box;
}

interface Box extends Size {
  children: PlacedChild[];
}

// Ajuste de scroll-fit de um wrap: escala aplicada aos filhos em
// fluxo, borda esquerda do conteúdo capturado (coordenada da
// página) e onde essa borda pousa dentro do pai (relativo).
interface ScrollFit {
  scale: number;
  contentLeft: number;
  targetLeft: number;
  members: Set<CaptureNode>;
}

interface Viewport {
  width: number;
  height: number;
}

interface MeasureOptions {
  ancestorRotation?: number;
  fill?: boolean;
  forcedWidth?: number;
  forcedHeight?: number;
}

const SCALED_STYLE_PROPS = [
  "font-size",
  "line-height",
  "letter-spacing",
  "padding",
  "padding-left",
  "padding-right",
  "padding-top",
  "padding-bottom",
  "border-radius",
  "border-top-left-radius",
  "border-top-right-radius",
  "border-bottom-right-radius",
  "border-bottom-left-radius",
  "gap",
  "row-gap",
  "column-gap",
  "width",
  "height",
];

// Região com scroll horizontal não existe num frame estático:
// conteúdo mais largo que o wrap overflow-x:auto escala pra caber
// na largura interna com respiro — geometria, fonte e padding
// juntos, como zoom out. Vale pro filho único (tabela de repos a
// 420px) e pra linha única de filhos (abas do Playground, com a
// última cortada). Trilha longa (carrossel) mantém o corte: cada
// item cabe, a trilha rola por desenho, e encolher abaixo da
// escala mínima da linha destruiria a leitura dos itens.
const SCROLL_FIT_BREATHING = 0.03;
const SCROLL_FIT_MIN_SINGLE = 0.4;
const SCROLL_FIT_MIN_ROW = 0.75;
// Controle absoluto meio fora do frame (seta do carrossel) entra
// inteiro com este respiro da borda; rótulo curto com
// letter-spacing colado na borda esquerda do pai ganha o mesmo.
const EDGE_BREATHING_PX = 2;
function scaleNodeStyles(node: CaptureNode, scale: number): CaptureNode {
  const styles = { ...node.styles };
  for (const prop of SCALED_STYLE_PROPS) {
    const value = styles[prop];
    if (!value) continue;
    styles[prop] = value.replace(
      /(-?[\d.]+)px/g,
      (_match, amount: string) => `${Number(amount) * scale}px`,
    );
  }
  return {
    ...node,
    styles: styles,
    children: node.children.map((child) => scaleNodeStyles(child, scale)),
  };
}

function scaleBox(box: Box, scale: number): Box {
  return {
    width: box.width * scale,
    height: box.height * scale,
    children: box.children.map((child) => ({
      node: scaleNodeStyles(child.node, scale),
      x: child.x * scale,
      y: child.y * scale,
      box: scaleBox(child.box, scale),
    })),
  };
}

function measureContextFor(base: number, viewport: Viewport): MeasureContext {
  return {
    base,
    viewportWidth: viewport.width,
    viewportHeight: viewport.height,
  };
}

// Largura intrínseca (shrink-to-fit), limitada ao teto quando o
// conteúdo pode quebrar; nowrap/flex sem shrink estoura de verdade.
function intrinsicWidth(
  node: CaptureNode,
  ceiling: number,
  viewport: Viewport,
  depth = 0,
): number {
  if (node.rect) return node.rect.width;
  const ctx = measureContextFor(ceiling, viewport);
  const cssWidth = px(node.styles.width, ctx);
  const horizontalExtras =
    paddingSide(node, "left", ceiling) +
    paddingSide(node, "right", ceiling) +
    borderTotals(node).horizontal;
  if (cssWidth !== null)
    return node.styles["box-sizing"] === "content-box"
      ? cssWidth + horizontalExtras
      : cssWidth;
  if (isTextLeaf(node)) {
    // Multilinha mede a maior linha, nunca a soma: gutter de
    // numeros "1\n2\n...\n15" virava caixa fantasma de 252px
    // e os numeros caiam sobre o codigo (Figma real 2026-12-29).
    const widest = Math.max(
      0,
      ...(node.text ?? "")
        .split("\n")
        .map((line) => estimatedTextWidth(node, line)),
    );
    return widest + horizontalExtras;
  }
  if (node.tag === "img")
    return Math.min(node.image?.width ?? 300, Math.max(ceiling, 0)) || 300;
  if (node.tag === "svg") {
    const viewBox = viewBoxOf(node);
    return viewBox[2] && viewBox[2] <= 64 ? viewBox[2] : 24;
  }
  if (node.tag === "input" || node.tag === "select")
    return Math.max(
      120,
      estimatedTextWidth(node, node.text ?? "") + horizontalExtras + 16,
    );
  if (depth > 12) return Math.min(ceiling, 200);
  const children = effectiveChildren(node).filter(
    (child) => !child.hidden && !isAbsolute(child),
  );
  if (!children.length)
    return node.text
      ? estimatedTextWidth(node, node.text) + horizontalExtras
      : horizontalExtras;
  const gap = px(node.styles.gap ?? node.styles["column-gap"], ctx) ?? 0;
  const display = node.styles.display;
  const outerWidth = (child: CaptureNode): number => {
    const margin = marginsOf(child, ceiling);
    return (
      intrinsicWidth(child, ceiling, viewport, depth + 1) +
      margin.left +
      margin.right
    );
  };
  let content: number;
  if (
    (display === "flex" || display === "inline-flex") &&
    node.styles["flex-direction"] !== "column"
  ) {
    content =
      children.reduce((sum, child) => sum + outerWidth(child), 0) +
      gap * Math.max(0, children.length - 1);
    if (node.styles["flex-wrap"] === "wrap")
      content = Math.min(content, ceiling);
  } else if (display === "grid" || display === "inline-grid") {
    const columns = gridColumns(node, ceiling, viewport, children.length);
    content =
      columns.reduce((sum, column) => sum + column, 0) +
      gap * (columns.length - 1);
  } else {
    content = Math.max(...children.map(outerWidth));
  }
  const total = content + horizontalExtras;
  const maxWidth = px(node.styles["max-width"], ctx);
  return maxWidth !== null ? Math.min(total, maxWidth) : total;
}

interface GridTrack {
  fixed?: number;
  fr?: number;
  minimum: number;
  auto?: boolean;
}

// Trilhas do grid-template-columns resolvidas em px.
function gridColumns(
  node: CaptureNode,
  innerWidth: number,
  viewport: Viewport,
  itemCount: number,
): number[] {
  const ctx = measureContextFor(innerWidth, viewport);
  const gap = px(node.styles["column-gap"] ?? node.styles.gap, ctx) ?? 0;
  const template = node.styles["grid-template-columns"]?.trim();
  if (!template || template === "none") return [innerWidth];
  const readTrack = (part: string): GridTrack => {
    const minmax = part.match(/^minmax\(([\s\S]+)\)$/);
    if (minmax?.[1]) {
      const [minimumRaw = "0", maximumRaw = "1fr"] = splitTopLevel(minmax[1]);
      const minimum = px(minimumRaw.trim(), ctx) ?? 0;
      const fr = maximumRaw.trim().match(/^([\d.]+)fr$/);
      if (fr) return { fr: Number(fr[1]), minimum };
      const maximum = px(maximumRaw.trim(), ctx);
      return {
        fixed: Math.max(minimum, Math.min(maximum ?? minimum, innerWidth)),
        minimum,
      };
    }
    const fr = part.match(/^([\d.]+)fr$/);
    if (fr) return { fr: Number(fr[1]), minimum: 0 };
    if (part === "auto" || part === "max-content" || part === "min-content")
      return { auto: true, minimum: 0 };
    return { fixed: px(part, ctx) ?? 0, minimum: 0 };
  };
  const tracks: GridTrack[] = [];
  for (const part of splitSpaces(template)) {
    const repeat = part.match(/^repeat\(([\s\S]+)\)$/);
    if (!repeat?.[1]) {
      tracks.push(readTrack(part));
      continue;
    }
    const [countRaw = "", ...rest] = splitTopLevel(repeat[1]);
    const trackText = rest.join(",").trim();
    const count = countRaw.trim();
    if (count === "auto-fit" || count === "auto-fill") {
      const track = readTrack(trackText);
      const minimum = Math.max(1, track.minimum || track.fixed || 200);
      let repetitions = Math.max(
        1,
        Math.floor((innerWidth + gap) / (minimum + gap)),
      );
      if (count === "auto-fit")
        repetitions = Math.min(repetitions, Math.max(1, itemCount));
      for (let i = 0; i < repetitions; i++) tracks.push({ ...track });
    } else {
      const repetitions = Math.max(1, Number(count) || 1);
      for (const sub of splitSpaces(trackText))
        for (let i = 0; i < repetitions; i++) tracks.push(readTrack(sub));
    }
  }
  if (!tracks.length) return [innerWidth];
  const children = effectiveChildren(node).filter(
    (child) => !child.hidden && !isAbsolute(child),
  );
  const widths = tracks.map((track, index) => {
    if (track.fixed !== undefined) return track.fixed;
    if (track.auto) {
      const items = children.filter(
        (_child, childIndex) => childIndex % tracks.length === index,
      );
      return items.length
        ? Math.max(
            ...items.map((child) =>
              intrinsicWidth(child, innerWidth, viewport),
            ),
          )
        : 0;
    }
    return track.minimum;
  });
  const totalFr = tracks.reduce((sum, track) => sum + (track.fr ?? 0), 0);
  if (totalFr > 0) {
    const fixedTotal =
      tracks.reduce(
        (sum, track, index) => sum + (track.fr ? 0 : (widths[index] ?? 0)),
        0,
      ) +
      gap * (tracks.length - 1);
    // minmax(min, 1fr): min é piso da trilha, não base somada ao fr.
    let remaining = Math.max(0, innerWidth - fixedTotal);
    let remainingFr = totalFr;
    const pending = tracks
      .map((track, index) => ({ track, index }))
      .filter(({ track }) => track.fr);
    for (const { track, index } of pending) {
      const proportional = (remaining * (track.fr ?? 0)) / remainingFr;
      if (proportional < track.minimum) {
        widths[index] = track.minimum;
        remaining -= track.minimum;
        remainingFr -= track.fr ?? 0;
      }
    }
    for (const { track, index } of pending) {
      if ((widths[index] ?? 0) <= track.minimum && remainingFr > 0)
        widths[index] = Math.max(
          track.minimum,
          (remaining * (track.fr ?? 0)) / remainingFr,
        );
    }
  }
  return widths;
}

function gridSpan(node: CaptureNode): number {
  const value = node.styles["grid-column"] ?? "";
  const span = value.match(/span\s+(\d+)/);
  if (span) return Math.max(1, Number(span[1]));
  const range = value.match(/^(\d+)\s*\/\s*(-?\d+)$/);
  if (range && Number(range[2]) > 0)
    return Math.max(1, Number(range[2]) - Number(range[1]));
  return 1;
}

// Rotação CSS do nó (computed style vem como matrix(a,b,c,d,tx,ty)).
// Retângulo capturado de elemento rotacionado é o AABB: emitir
// filhos com coordenadas AABB dentro de frame rotacionado
// sobrepunha as linhas no Figma real.
function rotationOf(node: CaptureNode): number {
  const transform = node.styles.transform ?? "";
  const matrix = transform.match(
    /matrix\((-?[\d.]+),\s*(-?[\d.]+),\s*(-?[\d.]+),\s*(-?[\d.]+),/,
  );
  if (matrix) return Math.atan2(Number(matrix[2]), Number(matrix[1]));
  const rotate = transform.match(/rotate\((-?[\d.]+)deg\)/);
  return rotate ? (Number(rotate[1]) * Math.PI) / 180 : 0;
}

function unrotatedSize(width: number, height: number, angle: number): Size {
  const cos = Math.abs(Math.cos(angle));
  const sin = Math.abs(Math.sin(angle));
  const determinant = cos * cos - sin * sin;
  if (Math.abs(determinant) < 0.01) return { width, height };
  return {
    width: Math.max(0, (width * cos - height * sin) / determinant),
    height: Math.max(0, (height * cos - width * sin) / determinant),
  };
}

// Chromium serializa align-items:flex-end como "flow-end" no
// computed style capturado; self-end e o align-self equivalente.
function isEndAlign(value: string | undefined): boolean {
  return ["flex-end", "end", "flow-end", "self-end"].includes(
    (value ?? "").trim(),
  );
}

// Distribuição do espaço livre no eixo principal (justify-content).
function justifyDistribution(
  justify: string | undefined,
  free: number,
  itemCount: number,
): { start: number; extraGap: number } {
  if (justify === "center") return { start: free / 2, extraGap: 0 };
  if (isEndAlign(justify)) return { start: free, extraGap: 0 };
  if (justify === "space-between" && itemCount > 1)
    return { start: 0, extraGap: free / (itemCount - 1) };
  if (justify === "space-around" && itemCount) {
    const extraGap = free / itemCount;
    return { start: extraGap / 2, extraGap };
  }
  if (justify === "space-evenly" && itemCount) {
    const extraGap = free / (itemCount + 1);
    return { start: extraGap, extraGap };
  }
  return { start: 0, extraGap: 0 };
}

function measureNode(
  node: CaptureNode,
  availableWidth: number,
  viewport: Viewport,
  options: MeasureOptions = {},
): Box {
  const widthCtx = measureContextFor(availableWidth, viewport);
  const heightCtx = { ...widthCtx, base: viewport.height };
  const padLeft = paddingSide(node, "left", availableWidth);
  const padRight = paddingSide(node, "right", availableWidth);
  const padTop = paddingSide(node, "top", availableWidth);
  const padBottom = paddingSide(node, "bottom", availableWidth);
  const border = borderTotals(node);
  const margin = marginsOf(node, availableWidth);
  const borderBox = node.styles["box-sizing"] !== "content-box";

  // Retângulo do navegador manda: posição dos filhos é o retângulo
  // deles menos o do pai (scroll em 0 na captura).
  if (node.rect) {
    const parentRect = node.rect;
    const angle = rotationOf(node) || (options.ancestorRotation ?? 0);
    // Pseudo capturado ja guarda width/height reais (computed
    // style), nao AABB: unrotatedSize de novo achatava os
    // pontinhos do terminal inclinado.
    const realSize =
      angle && !node.attributes?.["data-pseudo"]
        ? unrotatedSize(parentRect.width, parentRect.height, angle)
        : { width: parentRect.width, height: parentRect.height };
    const rawChildren = effectiveChildren(node);
    const overflowX = `${node.styles.overflow ?? ""} ${node.styles["overflow-x"] ?? ""}`;
    const parentClips = /hidden|clip|auto|scroll/.test(
      `${overflowX} ${node.styles["overflow-y"] ?? ""}`,
    );

    // Scroll-fit: filho único ou linha única de filhos em fluxo
    // mais larga que a largura interna do wrap com scroll escala
    // pra caber com respiro, centrada na caixa de conteúdo. Linha
    // única = todos os filhos dividem uma faixa vertical comum;
    // duas fileiras (grid que quebra) não escalam. Abaixo da
    // escala mínima é trilha longa de carrossel: mantém o corte.
    const scrollFit = ((): ScrollFit | null => {
      if (!/auto|scroll/.test(overflowX)) return null;
      const members = rawChildren.filter(
        (child) => !child.hidden && !isAbsolute(child),
      );
      if (!members.length || members.some((child) => !child.rect)) return null;
      const lefts = members.map((child) => child.rect?.x ?? 0);
      const rights = members.map(
        (child) => (child.rect?.x ?? 0) + (child.rect?.width ?? 0),
      );
      const tops = members.map((child) => child.rect?.y ?? 0);
      const bottoms = members.map(
        (child) => (child.rect?.y ?? 0) + (child.rect?.height ?? 0),
      );
      const contentLeft = Math.min(...lefts);
      const extent = Math.max(...rights) - contentLeft;
      const innerWidth =
        parentRect.width - padLeft - padRight - border.horizontal;
      if (innerWidth <= 0 || extent <= innerWidth + 2) return null;
      const single = members.length === 1;
      const singleRow = single || Math.max(...tops) < Math.min(...bottoms);
      if (!singleRow) return null;
      const scale = (innerWidth * (1 - SCROLL_FIT_BREATHING)) / extent;
      const minScale = single ? SCROLL_FIT_MIN_SINGLE : SCROLL_FIT_MIN_ROW;
      if (scale < minScale || scale >= 1) return null;
      const innerLeft = border.horizontal / 2 + padLeft;
      return {
        scale,
        contentLeft,
        targetLeft: innerLeft + (innerWidth - extent * scale) / 2,
        members: new Set(members),
      };
    })();

    // Clamp de borda: controle absoluto/fixed meio fora do frame
    // (seta do carrossel sobre a borda) é cortado pelo clip do
    // frame no Figma; entra inteiro com respiro. Só quando menos
    // da metade está fora (o resto é vazamento por desenho ou
    // painel fora da tela) e o pai não clipa (com clip do pai,
    // mover dentro do frame não descliparia nada).
    const edgeClampDelta = (child: CaptureNode): number => {
      if (angle || parentClips || !isAbsolute(child) || !child.rect) return 0;
      const width = child.rect.width;
      if (width <= 0 || width > viewport.width - EDGE_BREATHING_PX * 2)
        return 0;
      const left = child.rect.x;
      const right = left + width;
      // Metade exata fora também entra: a seta do carrossel nasce
      // translate(±50%) sobre a borda, e a condição estrita
      // (-left < width/2) deixava justamente ela cortada.
      if (left < 0 && -left <= width / 2) return EDGE_BREATHING_PX - left;
      if (right > viewport.width && right - viewport.width <= width / 2)
        return viewport.width - EDGE_BREATHING_PX - right;
      // Tablet: a seta cabe na tela mas metade fica fora do
      // carrossel, colada na borda do frame. Sem margem de tela
      // pra metade do controle, o desenho metade-fora não cabe:
      // entra pra dentro do pai posicionado com respiro. Com
      // margem (wide) o desenho do site fica como está.
      if (child.tag === "button") {
        const parentRight = parentRect.x + parentRect.width;
        if (
          left < parentRect.x &&
          left + width / 2 >= parentRect.x &&
          parentRect.x < width / 2
        )
          return parentRect.x + EDGE_BREATHING_PX - left;
        if (
          right > parentRight &&
          right - width / 2 <= parentRight &&
          viewport.width - parentRight < width / 2
        )
          return parentRight - EDGE_BREATHING_PX - right;
      }
      return 0;
    };

    // Respiro de rótulo: texto curto com letter-spacing colado na
    // borda esquerda do pai (01/02/03 do contato) perde o respiro
    // do glifo na métrica do Figma e nasce cortado; ganha 2px.
    // Texto centrado/à direita não encosta o glifo na borda.
    const labelInsetDelta = (child: CaptureNode, relX: number): number => {
      if (angle || relX < 0 || relX >= EDGE_BREATHING_PX) return 0;
      const text = child.text?.trim() ?? "";
      if (!text || text.length > 12 || text.includes("\n")) return 0;
      if (!isTextLeaf(child) || hasOwnBoxPaint(child)) return 0;
      const align = child.styles["text-align"];
      if (align === "center" || align === "right" || align === "end") return 0;
      const fontPx = px(child.styles["font-size"]) ?? 16;
      const tracking =
        px(child.styles["letter-spacing"], { fontSize: fontPx }) ?? 0;
      return tracking > 0 ? EDGE_BREATHING_PX : 0;
    };

    const children = rawChildren.map((rawChild) => {
      const fit = scrollFit?.members.has(rawChild) ? scrollFit : null;
      const scale = fit?.scale ?? 1;
      const child = scale < 1 ? scaleNodeStyles(rawChild, scale) : rawChild;
      const measured = measureNode(rawChild, parentRect.width, viewport, {
        fill: false,
        ...(angle ? { ancestorRotation: angle } : {}),
      });
      const box = scale < 1 ? scaleBox(measured, scale) : measured;
      let x =
        fit && rawChild.rect
          ? fit.targetLeft + (rawChild.rect.x - fit.contentLeft) * scale
          : child.rect
            ? child.rect.x - parentRect.x
            : padLeft;
      let y = child.rect ? child.rect.y - parentRect.y : padTop;
      if (angle && child.rect) {
        // Centro do filho no AABB do pai -> espaço sem rotação.
        const centerAabbX =
          child.rect.x +
          child.rect.width / 2 -
          (parentRect.x + parentRect.width / 2);
        const centerAabbY =
          child.rect.y +
          child.rect.height / 2 -
          (parentRect.y + parentRect.height / 2);
        const cos = Math.cos(-angle);
        const sin = Math.sin(-angle);
        const centerX = centerAabbX * cos - centerAabbY * sin;
        const centerY = centerAabbX * sin + centerAabbY * cos;
        x = centerX + realSize.width / 2 - box.width / 2;
        y = centerY + realSize.height / 2 - box.height / 2;
      } else {
        x += edgeClampDelta(rawChild);
        if (!fit) x += labelInsetDelta(rawChild, x);
      }
      return { node: child, x, y, box };
    });
    return {
      width: Math.max(0, realSize.width),
      height: Math.max(0, realSize.height),
      children,
    };
  }

  // --- largura ---
  const cssWidthRaw = node.styles.width?.trim();
  const cssWidth =
    cssWidthRaw &&
    !/^(auto|fit-content|max-content|min-content)$/.test(cssWidthRaw)
      ? px(cssWidthRaw, widthCtx)
      : null;
  let width: number;
  if (options.forcedWidth !== undefined) width = options.forcedWidth;
  else if (cssWidth !== null)
    width = borderBox
      ? cssWidth
      : cssWidth + padLeft + padRight + border.horizontal;
  else if (node.tag === "img" && node.image?.width)
    width = Math.min(node.image.width, availableWidth);
  else if (
    options.fill &&
    !isInline(node) &&
    !/^(fit-content|max-content|min-content)$/.test(cssWidthRaw ?? "")
  )
    width = availableWidth - margin.left - margin.right;
  else
    width = Math.min(
      intrinsicWidth(node, availableWidth, viewport),
      Math.max(0, availableWidth - margin.left - margin.right),
    );
  const maxWidth = px(node.styles["max-width"], widthCtx);
  const minWidth = px(node.styles["min-width"], widthCtx);
  if (maxWidth !== null && options.forcedWidth === undefined)
    width = Math.min(
      width,
      borderBox ? maxWidth : maxWidth + padLeft + padRight + border.horizontal,
    );
  if (minWidth !== null) width = Math.max(width, minWidth);
  width = Math.max(0, width);
  const innerWidth = Math.max(
    0,
    width - padLeft - padRight - border.horizontal,
  );
  const originX = padLeft + border.horizontal / 2;
  const originY = padTop + border.vertical / 2;

  // --- altura definida (antes dos filhos: justify distribui nela) ---
  const cssHeightRaw = node.styles.height?.trim();
  let cssHeight =
    cssHeightRaw && cssHeightRaw !== "auto"
      ? px(cssHeightRaw, heightCtx)
      : null;
  if (cssHeight !== null && !borderBox)
    cssHeight += padTop + padBottom + border.vertical;
  if (options.forcedHeight !== undefined) cssHeight = options.forcedHeight;

  // --- filhos / conteúdo ---
  const children = effectiveChildren(node);
  const placed: PlacedChild[] = [];
  let contentHeight = 0;

  const placeAbsolutes = (parentHeight: number): void => {
    for (const child of children.filter(isAbsolute)) {
      const childMargin = marginsOf(child, innerWidth);
      const left = px(child.styles.left, { ...widthCtx, base: width });
      const right = px(child.styles.right, { ...widthCtx, base: width });
      const top = px(child.styles.top, { ...heightCtx, base: parentHeight });
      const bottom = px(child.styles.bottom, {
        ...heightCtx,
        base: parentHeight,
      });
      const forcedWidth =
        left !== null && right !== null && !child.styles.width
          ? Math.max(0, width - left - right)
          : undefined;
      const box = measureNode(child, width, viewport, {
        fill: false,
        ...(forcedWidth !== undefined ? { forcedWidth } : {}),
      });
      const x =
        left !== null
          ? left + childMargin.left
          : right !== null
            ? width - right - box.width - childMargin.right
            : Math.max(0, (width - box.width) / 2);
      const y =
        top !== null
          ? top + childMargin.top
          : bottom !== null
            ? parentHeight - bottom - box.height - childMargin.bottom
            : Math.max(0, (parentHeight - box.height) / 2);
      placed.push({ node: child, x, y, box });
    }
  };
  const placeHidden = (child: CaptureNode, x: number, y: number): void => {
    placed.push({
      node: child,
      x,
      y,
      box: measureNode(child, innerWidth, viewport, { fill: false }),
    });
  };

  if (isTextLeaf(node)) {
    const lines = wrappedLineCount(
      node,
      node.text ?? "",
      Math.max(8, innerWidth),
    );
    contentHeight = lines * lineHeightOf(node);
  } else if (node.tag === "svg") {
    const viewBox = viewBoxOf(node);
    const scale = viewBox[2] && viewBox[2] > 0 ? width / viewBox[2] : 1;
    for (const child of children) {
      const box = measureNode(child, width, viewport, { fill: false });
      const x = child.attributes?.x ? Number(child.attributes.x) * scale : 0;
      const y = child.attributes?.y ? Number(child.attributes.y) * scale : 0;
      placed.push({ node: child, x, y, box });
    }
    contentHeight =
      viewBox[3] && viewBox[2] ? (width * viewBox[3]) / viewBox[2] : width;
  } else if (children.length) {
    const display = node.styles.display;
    const inFlow = children.filter((child) => !isAbsolute(child));
    const gapParts = splitSpaces(node.styles.gap ?? "");
    const rowGap = px(node.styles["row-gap"] ?? gapParts[0], widthCtx) ?? 0;
    const columnGap =
      px(node.styles["column-gap"] ?? gapParts[1] ?? gapParts[0], widthCtx) ??
      0;

    if (display === "grid" || display === "inline-grid") {
      const columns = gridColumns(
        node,
        innerWidth,
        viewport,
        inFlow.filter((child) => !child.hidden).length,
      );
      const columnX: number[] = [];
      let accumulated = originX;
      for (const column of columns) {
        columnX.push(accumulated);
        accumulated += column + columnGap;
      }
      for (const child of inFlow.filter((candidate) => candidate.hidden))
        placeHidden(child, originX, originY);
      const visible = inFlow.filter((child) => !child.hidden);
      let y = originY;
      let index = 0;
      while (index < visible.length) {
        const rowItems: {
          node: CaptureNode;
          x: number;
          box: Box;
          margin: Margins;
        }[] = [];
        let column = 0;
        while (index < visible.length && column < columns.length) {
          const child = visible[index];
          if (!child) break;
          const span = Math.min(gridSpan(child), columns.length - column);
          const itemWidth =
            columns
              .slice(column, column + span)
              .reduce((sum, c) => sum + c, 0) +
            columnGap * (span - 1);
          const childMargin = marginsOf(child, innerWidth);
          const justifySelf =
            child.styles["justify-self"] ?? node.styles["place-items"];
          const box = measureNode(child, itemWidth, viewport, {
            fill: !(
              justifySelf === "center" ||
              justifySelf === "start" ||
              justifySelf === "flex-start" ||
              isEndAlign(justifySelf)
            ),
          });
          let x = (columnX[column] ?? originX) + childMargin.left;
          if (box.width < itemWidth) {
            if (justifySelf === "center") x += (itemWidth - box.width) / 2;
            else if (isEndAlign(justifySelf)) x += itemWidth - box.width;
          }
          rowItems.push({ node: child, x, box, margin: childMargin });
          column += span;
          index++;
        }
        const rowHeight = Math.max(
          0,
          ...rowItems.map(
            (item) => item.box.height + item.margin.top + item.margin.bottom,
          ),
        );
        for (const item of rowItems) {
          const align = node.styles["align-items"];
          if (
            (!align || align === "stretch" || align === "normal") &&
            !item.node.styles.height &&
            item.box.height < rowHeight
          )
            item.box.height = rowHeight - item.margin.top - item.margin.bottom;
          let itemY = y + item.margin.top;
          if (align === "center") itemY += (rowHeight - item.box.height) / 2;
          else if (isEndAlign(align)) itemY += rowHeight - item.box.height;
          placed.push({ node: item.node, x: item.x, y: itemY, box: item.box });
        }
        y += rowHeight + rowGap;
      }
      contentHeight = Math.max(0, y - rowGap - originY);
    } else if (
      (display === "flex" || display === "inline-flex") &&
      node.styles["flex-direction"] !== "column" &&
      node.styles["flex-direction"] !== "column-reverse"
    ) {
      // Flex linha: base (basis/width/intrínseca), grow/shrink, wrap.
      interface FlexItem {
        node: CaptureNode;
        box: Box;
        margin: Margins;
        base: number;
      }
      const items: FlexItem[] = [];
      for (const child of inFlow) {
        const childMargin = marginsOf(child, innerWidth);
        if (child.hidden) {
          placeHidden(child, originX, originY);
          continue;
        }
        const basisRaw = child.styles["flex-basis"]?.trim();
        const basis =
          basisRaw && basisRaw !== "auto" && basisRaw !== "content"
            ? px(basisRaw, { ...widthCtx, base: innerWidth })
            : null;
        const base =
          basis ??
          px(child.styles.width, { ...widthCtx, base: innerWidth }) ??
          (node.tag === "tr"
            ? innerWidth / Math.max(1, inFlow.filter((c) => !c.hidden).length)
            : intrinsicWidth(child, innerWidth, viewport));
        items.push({
          node: child,
          margin: childMargin,
          base: Math.max(0, base),
          box: { width: 0, height: 0, children: [] },
        });
      }
      const lines: FlexItem[][] = [];
      if (node.styles["flex-wrap"] === "wrap") {
        let currentLine: FlexItem[] = [];
        let occupied = 0;
        for (const item of items) {
          const itemWidth = item.base + item.margin.left + item.margin.right;
          if (
            currentLine.length &&
            occupied + columnGap + itemWidth > innerWidth
          ) {
            lines.push(currentLine);
            currentLine = [];
            occupied = 0;
          }
          occupied += (currentLine.length ? columnGap : 0) + itemWidth;
          currentLine.push(item);
        }
        if (currentLine.length) lines.push(currentLine);
      } else if (items.length) lines.push(items);

      let y = originY;
      for (const line of lines) {
        const occupiedBase =
          line.reduce(
            (sum, item) =>
              sum + item.base + item.margin.left + item.margin.right,
            0,
          ) +
          columnGap * Math.max(0, line.length - 1);
        const free = innerWidth - occupiedBase;
        const totalGrow = line.reduce(
          (sum, item) => sum + (Number(item.node.styles["flex-grow"]) || 0),
          0,
        );
        const totalShrink = line.reduce(
          (sum, item) =>
            sum +
            (Number(item.node.styles["flex-shrink"] ?? 1) || 0) * item.base,
          0,
        );
        for (const item of line) {
          let itemWidth = item.base;
          const grow = Number(item.node.styles["flex-grow"]) || 0;
          const shrink = Number(item.node.styles["flex-shrink"] ?? 1) || 0;
          if (free > 0 && totalGrow > 0) itemWidth += (free * grow) / totalGrow;
          else if (free < 0 && totalShrink > 0 && shrink > 0)
            itemWidth = Math.max(
              0,
              itemWidth + (free * shrink * item.base) / totalShrink,
            );
          item.box = measureNode(item.node, innerWidth, viewport, {
            forcedWidth: itemWidth,
          });
        }
        const occupiedFinal =
          line.reduce(
            (sum, item) =>
              sum + item.box.width + item.margin.left + item.margin.right,
            0,
          ) +
          columnGap * Math.max(0, line.length - 1);
        const leftover = Math.max(0, innerWidth - occupiedFinal);
        const distribution = justifyDistribution(
          node.styles["justify-content"],
          leftover,
          line.length,
        );
        let x = originX + distribution.start;
        const lineHeight = Math.max(
          cssHeight !== null && lines.length === 1
            ? cssHeight - padTop - padBottom - border.vertical
            : 0,
          ...line.map(
            (item) => item.box.height + item.margin.top + item.margin.bottom,
          ),
        );
        for (const item of line) {
          const alignSelf = item.node.styles["align-self"];
          const align =
            alignSelf && alignSelf !== "auto"
              ? alignSelf
              : node.styles["align-items"];
          if (
            (!align || align === "stretch" || align === "normal") &&
            !item.node.styles.height &&
            item.box.height < lineHeight
          )
            item.box.height = lineHeight - item.margin.top - item.margin.bottom;
          let itemY = y + item.margin.top;
          if (align === "center") itemY += (lineHeight - item.box.height) / 2;
          else if (isEndAlign(align)) itemY += lineHeight - item.box.height;
          if (item.margin.autoTop && cssHeight !== null)
            itemY = Math.max(itemY, cssHeight - padBottom - item.box.height);
          placed.push({
            node: item.node,
            x: x + item.margin.left,
            y: itemY,
            box: item.box,
          });
          x +=
            item.margin.left +
            item.box.width +
            item.margin.right +
            columnGap +
            distribution.extraGap;
        }
        y += lineHeight + rowGap;
      }
      contentHeight = Math.max(0, y - rowGap - originY);
    } else if (display === "flex" || display === "inline-flex") {
      // Flex coluna.
      const align = node.styles["align-items"];
      const stretch = !align || align === "stretch" || align === "normal";
      const items: { node: CaptureNode; box: Box; margin: Margins }[] = [];
      for (const child of inFlow) {
        const childMargin = marginsOf(child, innerWidth);
        if (child.hidden) {
          placeHidden(child, originX, originY);
          continue;
        }
        const box = measureNode(child, innerWidth, viewport, { fill: stretch });
        items.push({ node: child, box, margin: childMargin });
      }
      const occupied =
        items.reduce(
          (sum, item) =>
            sum + item.box.height + item.margin.top + item.margin.bottom,
          0,
        ) +
        rowGap * Math.max(0, items.length - 1);
      const innerHeight =
        cssHeight !== null
          ? cssHeight - padTop - padBottom - border.vertical
          : occupied;
      const leftover = Math.max(0, innerHeight - occupied);
      const distribution = justifyDistribution(
        node.styles["justify-content"],
        leftover,
        items.length,
      );
      let y = originY + distribution.start;
      for (const item of items) {
        let x = originX + item.margin.left;
        if (item.box.width < innerWidth) {
          if (
            align === "center" ||
            (item.margin.autoLeft && item.margin.autoRight)
          )
            x = originX + (innerWidth - item.box.width) / 2;
          else if (isEndAlign(align))
            x = originX + innerWidth - item.box.width - item.margin.right;
        }
        placed.push({
          node: item.node,
          x,
          y: y + item.margin.top,
          box: item.box,
        });
        y +=
          item.margin.top +
          item.box.height +
          item.margin.bottom +
          rowGap +
          distribution.extraGap;
      }
      contentHeight = occupied;
    } else {
      // Block + fluxo inline.
      let y = originY;
      let previousMarginBottom = 0;
      let index = 0;
      while (index < inFlow.length) {
        const child = inFlow[index];
        if (!child) break;
        if (child.hidden) {
          placeHidden(child, originX, y);
          index++;
          continue;
        }
        if (isInline(child) && child.tag !== "img") {
          // Linha inline: itens lado a lado quebrando na largura.
          let x = originX;
          let inlineLineHeight = 0;
          while (index < inFlow.length) {
            const item = inFlow[index];
            if (!item || item.hidden || !isInline(item) || item.tag === "img")
              break;
            const itemMargin = marginsOf(item, innerWidth);
            const box = measureNode(item, innerWidth, viewport, {
              fill: false,
            });
            const itemWidth = box.width + itemMargin.left + itemMargin.right;
            if (x > originX && x + itemWidth > originX + innerWidth) {
              y += inlineLineHeight;
              x = originX;
              inlineLineHeight = 0;
            }
            placed.push({
              node: item,
              x: x + itemMargin.left,
              y: y + Math.max(previousMarginBottom, itemMargin.top),
              box,
            });
            x += itemWidth + 4;
            inlineLineHeight = Math.max(
              inlineLineHeight,
              box.height + itemMargin.top + itemMargin.bottom,
            );
            index++;
          }
          y += inlineLineHeight;
          previousMarginBottom = 0;
          continue;
        }
        const childMargin = marginsOf(child, innerWidth);
        const box = measureNode(child, innerWidth, viewport, { fill: true });
        let x = originX + childMargin.left;
        if (
          box.width < innerWidth &&
          childMargin.autoLeft &&
          childMargin.autoRight
        )
          x = originX + (innerWidth - box.width) / 2;
        else if (box.width < innerWidth && childMargin.autoLeft)
          x = originX + innerWidth - box.width;
        const itemY = y + Math.max(previousMarginBottom, childMargin.top);
        placed.push({ node: child, x, y: itemY, box });
        y = itemY + box.height;
        previousMarginBottom = childMargin.bottom;
        index++;
      }
      contentHeight = Math.max(0, y + previousMarginBottom - originY);
    }
  } else if (node.text) {
    contentHeight =
      wrappedLineCount(node, node.text, Math.max(8, innerWidth)) *
      lineHeightOf(node);
  }

  // --- altura final ---
  const aspectRaw = node.styles["aspect-ratio"]?.trim();
  const aspect =
    aspectRaw?.match(/^([\d.]+)\s*\/\s*([\d.]+)$/) ??
    (aspectRaw && /^[\d.]+$/.test(aspectRaw)
      ? [aspectRaw, aspectRaw, "1"]
      : null);
  let height: number;
  if (cssHeight !== null) height = cssHeight;
  else if (aspect?.[1] && aspect[2])
    height = (width * Number(aspect[2])) / Number(aspect[1]);
  else if (node.tag === "img" && node.image?.width && node.image.height)
    height = (width * node.image.height) / node.image.width;
  else if (
    node.tag === "canvas" &&
    node.attributes?.width &&
    node.attributes.height
  )
    height =
      (width * Number(node.attributes.height)) / Number(node.attributes.width);
  else if (node.tag === "input" || node.tag === "select")
    height = lineHeightOf(node) + padTop + padBottom + border.vertical;
  else if (node.tag === "textarea")
    height =
      lineHeightOf(node) * (Number(node.attributes?.rows) || 3) +
      padTop +
      padBottom +
      border.vertical;
  else if (node.tag === "hr") height = Math.max(1, border.vertical);
  else height = contentHeight + padTop + padBottom + border.vertical;
  const minHeight = px(node.styles["min-height"], heightCtx);
  const maxHeight = px(node.styles["max-height"], heightCtx);
  if (minHeight !== null) height = Math.max(height, minHeight);
  if (maxHeight !== null) height = Math.min(height, maxHeight);
  height = Math.max(0, height);

  placeAbsolutes(height);
  // Ordem do documento preservada (absoluto não vai pro fim da
  // pilha de camadas).
  const documentOrder = new Map(children.map((child, index) => [child, index]));
  placed.sort(
    (a, b) =>
      (documentOrder.get(a.node) ?? 0) - (documentOrder.get(b.node) ?? 0),
  );
  return { width, height, children: placed };
}

// ---------------------------------------------------------------------
// Contexto de emissão e paints ligados ao tema
// ---------------------------------------------------------------------

interface SymbolText {
  guid: FigGuidParts;
  path: string;
  characters: string;
}
interface SymbolImage {
  guid: FigGuidParts;
  path: string;
  src: string;
}
interface SymbolNode {
  guid: FigGuidParts;
  path: string;
  hidden: boolean;
}
interface SymbolInfo {
  guid: FigGuidParts;
  size: Size;
  name: string;
  texts: SymbolText[];
  images: SymbolImage[];
  nodes: SymbolNode[];
}

interface VariableRef {
  guid: FigGuidParts;
}

interface ThemeToken {
  name: string;
  ref: VariableRef;
  light: string | null;
  dark: string | null;
}

interface EmitContext {
  nodes: FigNodeChange[];
  blobs: Uint8Array[];
  blobIndex: Map<string, number>;
  nextLocal: number;
  symbols: Map<string, SymbolInfo>;
  collectingTexts?: SymbolText[];
  collectingImages?: SymbolImage[];
  collectingNodes?: SymbolNode[];
  currentPath?: string | undefined;
  textPathQueue?: string[];
  imagePathQueue?: string[];
  viewport: Viewport;
  images: Map<string, Uint8Array>;
  currentSvgScale?: number;
  // Variáveis do theme pré-alocadas (nome --x -> guid do nó
  // VARIABLE) pra paint nascer ligado via colorVar.
  variables: Map<string, VariableRef>;
  // Valores por mode e tokens com o par claro/escuro: a captura de
  // uma tela clara traz rgb do mode claro, e casar só por valor é
  // ambíguo (#fafafa é --page no claro e --text no escuro). O
  // casamento usa tema da tela/modelo + papel do paint + par de
  // modes. currentTheme é o tema da tela/símbolo sendo emitido.
  themeValues: Record<ThemeName, Map<string, string>>;
  themeTokens: ThemeToken[];
  currentTheme: ThemeName;
  // Variavel derivada token+alfa (parada de gradiente/pattern):
  // colorVar pro token opaco resolvia o alfa como cor solida.
  alphaVariables: Map<
    string,
    { ref: VariableRef; token: ThemeToken; alpha: number }
  >;
  themeCollectionLocal: number;
  internalGuid: FigGuidParts | null;
}

function registerBlob(ctx: EmitContext, bytes: Uint8Array): number {
  const key = [...bytes].join(",");
  const existing = ctx.blobIndex.get(key);
  if (existing !== undefined) return existing;
  const index = ctx.blobs.length;
  ctx.blobs.push(bytes);
  ctx.blobIndex.set(key, index);
  return index;
}

// Todo VECTOR nasce com vectorData da geometria final que o
// fillGeometry cacheia: e a fonte da qual a instancia deriva o
// conteudo do simbolo (sem ela, sol vazio no pc e visivel no
// tablet inline, com nos identicos).
function attachVectorData(
  ctx: EmitContext,
  fields: FigNodeChange,
  commands: PathCommand[],
  windingRule: "NONZERO" | "ODD",
): void {
  const size = fields.size as { x: number; y: number };
  fields.vectorData = {
    vectorNetworkBlob: registerBlob(
      ctx,
      vectorNetworkBlob(commands, windingRule),
    ),
    normalizedSize: { x: size.x, y: size.y },
  };
}

function rectangleBlob(
  width: number,
  height: number,
  radius: number | CornerRadii,
): Uint8Array {
  const limit = Math.min(width / 2, height / 2);
  const radii: CornerRadii =
    typeof radius === "number" ? [radius, radius, radius, radius] : radius;
  const clamped: CornerRadii = [
    Math.max(0, Math.min(radii[0], limit)),
    Math.max(0, Math.min(radii[1], limit)),
    Math.max(0, Math.min(radii[2], limit)),
    Math.max(0, Math.min(radii[3], limit)),
  ];
  return commandsBlob(roundedRectCommands(0, 0, width, height, clamped), 1);
}

// Raio por canto do estilo capturado: shorthand de 1-4 valores na
// ordem topo-esquerda/topo-direita/baixo-direita/baixo-esquerda,
// longhand do canto vencendo. Elíptico (`10px 20px / 5px` ou
// longhand `10px 5px`) sai pelo raio horizontal — o Figma só tem
// um raio por canto. Clampa na metade do menor lado (pílula 999px).
export function cornerRadiiOf(
  styles: Record<string, string>,
  size: Size,
): CornerRadii {
  const base = Math.min(size.width, size.height);
  const limit = base / 2;
  const radiusValueOf = (token: string | undefined): number =>
    Math.max(0, Math.min(px(token, { base }) ?? 0, limit));
  const horizontal = (styles["border-radius"] ?? "").split("/")[0] ?? "";
  const tokens = splitSpaces(horizontal.trim());
  const expanded: (string | undefined)[] =
    tokens.length === 1
      ? [tokens[0], tokens[0], tokens[0], tokens[0]]
      : tokens.length === 2
        ? [tokens[0], tokens[1], tokens[0], tokens[1]]
        : tokens.length === 3
          ? [tokens[0], tokens[1], tokens[2], tokens[1]]
          : [tokens[0], tokens[1], tokens[2], tokens[3]];
  const longhands = [
    "border-top-left-radius",
    "border-top-right-radius",
    "border-bottom-right-radius",
    "border-bottom-left-radius",
  ] as const;
  const radii = expanded.map((token, index) => {
    const longhand = styles[longhands[index] ?? ""];
    return radiusValueOf(longhand ? splitSpaces(longhand.trim())[0] : token);
  });
  return [radii[0] ?? 0, radii[1] ?? 0, radii[2] ?? 0, radii[3] ?? 0];
}

// Referência a um nó VARIABLE local: só o guid. key/assetRef são
// endereço de asset publicado de biblioteca; variável local com key
// some do painel de variáveis do arquivo.
function variableBinding(ref: VariableRef): FigRecord {
  return {
    value: { alias: { guid: ref.guid } },
    dataType: "ALIAS",
    resolvedDataType: "COLOR",
  };
}

function solidPaint(color: Rgba, ref?: VariableRef | null): FigPaint {
  return {
    type: "SOLID",
    color: { ...color, a: 1 },
    opacity: color.a,
    visible: true,
    blendMode: "NORMAL",
    ...(ref ? { colorVar: variableBinding(ref) } : {}),
  };
}

// Effects do nó: box-shadow (DROP/INNER, múltiplo, inset) e blur
// de backdrop-filter/filter. A captura sempre guardou esses
// estilos, mas o emissor não escrevia effect nenhum: sombra de
// card e vidro do header sumiam no Figma sem divergência no
// comparador (905 nós com box-shadow e 218 com backdrop no lab
// html real, zero effects no .fig). Raio vai 1:1 do px capturado.
export function figEffectsOf(styles: Record<string, string>): FigEffect[] {
  const effects: FigEffect[] = [];
  // text-shadow (glow do titulo) e filter drop-shadow viram
  // DROP_SHADOW igual box-shadow, sem spread.
  const dropShadowFilter = styles.filter?.match(
    /drop-shadow\(\s*([^)]+)\)/,
  )?.[1];
  const shadowSources = [
    styles["box-shadow"]?.trim(),
    styles["text-shadow"]?.trim(),
    dropShadowFilter?.trim(),
  ];
  for (const shadow of shadowSources) {
    if (shadow && shadow !== "none") {
      for (const part of splitTopLevel(shadow)) {
        const tokens = splitSpaces(part.trim());
        const inset = tokens.includes("inset");
        const lengths: number[] = [];
        let color: Rgba | null = null;
        for (const token of tokens) {
          if (token === "inset") continue;
          if (/^-?[\d.]+(px|rem|em)?$/.test(token)) {
            const value = px(token);
            if (value !== null) lengths.push(value);
            continue;
          }
          color ??= parseCssColor(token);
        }
        // Sem cor resolvível (var() sem tema) não inventa sombra.
        if (lengths.length < 2 || !color) continue;
        effects.push({
          type: inset ? "INNER_SHADOW" : "DROP_SHADOW",
          color,
          offset: { x: lengths[0] ?? 0, y: lengths[1] ?? 0 },
          radius: Math.max(0, lengths[2] ?? 0),
          spread: lengths[3] ?? 0,
          visible: true,
          blendMode: "NORMAL",
          ...(inset ? {} : { showShadowBehindNode: true }),
        });
      }
    }
  }
  const blurOf = (value: string | undefined): number | null => {
    const match = value?.match(/blur\(\s*([^)]+)\)/);
    return match ? px(match[1]?.trim()) : null;
  };
  const backdrop = blurOf(
    styles["backdrop-filter"] ?? styles["-webkit-backdrop-filter"],
  );
  if (backdrop !== null && backdrop > 0)
    effects.push({
      type: "BACKGROUND_BLUR",
      radius: backdrop,
      visible: true,
      blendMode: "NORMAL",
    });
  const foreground = blurOf(styles.filter);
  if (foreground !== null && foreground > 0)
    effects.push({
      type: "FOREGROUND_BLUR",
      radius: foreground,
      visible: true,
      blendMode: "NORMAL",
    });
  return effects;
}

function colorKey(color: Partial<Rgba>): string {
  const channel = (value: number | undefined): number =>
    Math.round(Math.max(0, Math.min(1, Number(value ?? 0))) * 255);
  return `${channel(color.r)},${channel(color.g)},${channel(color.b)},${channel(color.a ?? 1)}`;
}

// Papel do paint e papel do token pelo nome. Valor igual em tokens
// diferentes é ambíguo: #18181b é --text no claro e --surface no
// escuro. Sem origem var(--x) na captura (computed style entrega
// rgb), quem desambigua é papel + par claro/escuro: paint de texto
// nunca liga em token de fundo/borda, fundo nunca em token de
// texto/borda. Token neutro (marca, estado) serve a qualquer papel.
// Nome fora do vocabulário conhecido é neutro — na dúvida, literal
// é mais honesto que vínculo invertido.
type PaintRole = "text" | "background" | "border" | "svg";
type TokenRole = "text" | "background" | "border" | "neutral";

function tokenRole(name: string): TokenRole {
  const bare = name.replace(/^--/, "").toLowerCase();
  if (
    /(^|-)(text|foreground|ink|muted|subtle|caption|placeholder|heading|body-text)(-|$)/.test(
      bare,
    )
  )
    return "text";
  if (/(^|-)(line|border|divider|outline|separator|stroke)(-|$)/.test(bare))
    return "border";
  if (
    /(^|-)(page|surface|background|bg|card|panel|overlay|canvas|base|sheet|popover)(-|$)/.test(
      bare,
    )
  )
    return "background";
  return "neutral";
}

const COMPATIBLE_TOKEN_ROLES: Record<PaintRole, TokenRole[]> = {
  text: ["text", "neutral"],
  background: ["background", "neutral"],
  // Borda/stroke de ícone costuma ser cor de texto; fundo não.
  border: ["border", "text", "neutral"],
  svg: ["text", "background", "neutral"],
};

// Qual variável liga este paint: var(--x) explícito manda. Cor
// literal só liga token cujo valor NO TEMA DA TELA/MODELO é
// exatamente a cor do paint — ligar pelo valor do outro mode
// recolore o paint no mode da tela. Cor que só existe no outro
// mode, ou sem candidato compatível com o papel, fica literal.
// Só liga se o par claro/escuro for único; ambiguidade real fica
// literal, nunca chute.
function variableForPaint(
  ctx: EmitContext,
  rawValue: string | undefined,
  resolvedColor: Rgba | null,
  role: PaintRole = "background",
  constant = false,
): VariableRef | null {
  const explicit = rawValue
    ?.trim()
    .match(/^var\(\s*(--[\w-]+)\s*(?:,[\s\S]*)?\)$/);
  if (explicit?.[1]) return ctx.variables.get(explicit[1]) ?? null;
  // Cor constante entre temas (evidência do par claro/escuro):
  // literal nos dois modes, nunca token.
  if (constant) return null;
  if (!resolvedColor) return null;
  const key = colorKey(resolvedColor);
  const compatible = (token: ThemeToken): boolean =>
    COMPATIBLE_TOKEN_ROLES[role].includes(tokenRole(token.name));
  let candidates = ctx.themeTokens.filter(
    (token) => token[ctx.currentTheme] === key && compatible(token),
  );
  // color-mix com var(--page) a 78% computa o rgb da página com
  // alfa .78: liga o token, o alfa vai na opacidade do paint.
  if (!candidates.length && resolvedColor.a < 1) {
    const rgb = key.split(",").slice(0, 3).join(",");
    candidates = ctx.themeTokens.filter(
      (token) =>
        (token[ctx.currentTheme] ?? "").split(",").slice(0, 3).join(",") ===
          rgb && compatible(token),
    );
  }
  if (!candidates.length) return null;
  const pairs = new Set(
    candidates.map((token) => `${token.light}|${token.dark}`),
  );
  return pairs.size === 1 ? (candidates[0]?.ref ?? null) : null;
}

// Variavel do paint translucido: token cujo RGB casa no tema
// atual (par claro/escuro unico, papel compativel) com o alfa
// embutido no valor de cada mode. Sem candidato unico, literal.
function alphaVariableForPaint(
  ctx: EmitContext,
  color: Rgba,
  role: PaintRole = "svg",
): VariableRef | null {
  if (color.a <= 0) return null;
  const rgb = colorKey(color).split(",").slice(0, 3).join(",");
  const rgbOf = (key: string | null): string =>
    (key ?? "").split(",").slice(0, 3).join(",");
  const alphaOf = (key: string | null): number =>
    Number((key ?? "").split(",")[3] ?? 255);
  let candidates = ctx.themeTokens.filter(
    (token) =>
      rgbOf(token[ctx.currentTheme]) === rgb &&
      alphaOf(token[ctx.currentTheme]) >= 255 &&
      COMPATIBLE_TOKEN_ROLES[role].includes(tokenRole(token.name)),
  );
  if (!candidates.length)
    candidates = ctx.themeTokens.filter(
      (token) =>
        (rgbOf(token.light) === rgb || rgbOf(token.dark) === rgb) &&
        alphaOf(token.light) >= 255 &&
        alphaOf(token.dark) >= 255 &&
        COMPATIBLE_TOKEN_ROLES[role].includes(tokenRole(token.name)),
    );
  const pairs = new Set(
    candidates.map((token) => `${token.light}|${token.dark}`),
  );
  if (pairs.size !== 1) return null;
  const token = candidates[0];
  if (!token) return null;
  if (color.a >= 1) return token.ref;
  const alpha = Math.round(color.a * 1000) / 1000;
  const key = `${token.name}|${alpha}`;
  const existing = ctx.alphaVariables.get(key);
  if (existing) return existing.ref;
  const ref = { guid: guidOf(1, ctx.nextLocal++) };
  ctx.alphaVariables.set(key, { ref, token, alpha });
  return ref;
}

// Tema do modelo de componente quando o bundle não traz temaModelo:
// qual mode explica mais cores literais da subárvore. Empate ou sem
// evidência = tema padrão.
function inferModelTheme(
  ctx: EmitContext,
  model: CaptureNode,
  fallback: ThemeName,
): ThemeName {
  const score: Record<ThemeName, number> = { light: 0, dark: 0 };
  const visit = (node: CaptureNode): void => {
    for (const prop of [
      "color",
      "background-color",
      "border-color",
      "fill",
      "stroke",
    ]) {
      const raw = node.styles[prop];
      if (!raw || raw.includes("var(")) continue;
      const color = parseCssColor(raw);
      if (!color) continue;
      const key = colorKey(color);
      for (const mode of ["light", "dark"] as const)
        if (ctx.themeTokens.some((token) => token[mode] === key)) score[mode]++;
    }
    for (const child of node.children) visit(child);
  };
  visit(model);
  if (score.light === score.dark) return fallback;
  return score.light > score.dark ? "light" : "dark";
}

// Cor de um estilo resolvendo var(--x) pelo valor do tema atual (a
// captura via navegador entrega rgb literal; via fetch pode
// entregar var()).
function styleColor(
  ctx: EmitContext,
  rawValue: string | undefined,
): Rgba | null {
  if (!rawValue) return null;
  const explicit = rawValue
    .trim()
    .match(/^var\(\s*(--[\w-]+)\s*(?:,\s*([\s\S]*))?\)$/);
  if (explicit?.[1]) {
    const value =
      ctx.themeValues[ctx.currentTheme].get(explicit[1]) ?? explicit[2];
    return value ? parseCssColor(value) : null;
  }
  return parseCssColor(rawValue);
}

function commonFields(
  ctx: EmitContext,
  parent: FigGuidParts,
  index: number,
  type: string,
  name: string,
  size: Size,
  x: number,
  y: number,
  visible: boolean,
): FigNodeChange {
  const local = ctx.nextLocal++;
  return {
    guid: guidOf(1, local),
    phase: "CREATED",
    parentIndex: { guid: parent, position: siblingPosition(index) },
    type,
    name,
    visible,
    locked: false,
    opacity: 1,
    blendMode: "NORMAL",
    size: { x: clampFinite(size.width, 1), y: clampFinite(size.height, 1) },
    transform: translationMatrix(x, y),
    strokeWeight: 0,
    strokeAlign: "INSIDE",
    strokeJoin: "MITER",
    horizontalConstraint: "MIN",
    verticalConstraint: "MIN",
  };
}

function svgScale(ctx: EmitContext, node: CaptureNode, size: Size): number {
  if (node.tag !== "svg") return ctx.currentSvgScale ?? 1;
  const viewBoxWidth = viewBoxOf(node)[2];
  if (viewBoxWidth && viewBoxWidth > 0) return size.width / viewBoxWidth;
  return 1;
}

// Paint IMAGE com os bytes em images/<sha1> no contêiner, como no
// .fig real (hash de 20 bytes + nome + dimensões originais).
function imagePaint(ctx: EmitContext, node: CaptureNode): FigPaint | null {
  if (!node.image) return null;
  const bytes = Uint8Array.from(atob(node.image.data), (char) =>
    char.charCodeAt(0),
  );
  const hash = createHash("sha1").update(bytes).digest();
  const key = `images/${hash.toString("hex")}`;
  if (!ctx.images.has(key)) ctx.images.set(key, bytes);
  const name =
    node.image.src
      .split("/")
      .at(-1)
      ?.replace(/\.[^.]+$/, "") || "image";
  return {
    type: "IMAGE",
    opacity: 1,
    visible: true,
    blendMode: "NORMAL",
    transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
    image: { hash: [...hash], name },
    imageScaleMode:
      node.styles["object-fit"] === "contain"
        ? "FIT"
        : node.styles["object-fit"] === "fill"
          ? "STRETCH"
          : "FILL",
    ...(node.image.width
      ? { originalImageWidth: Math.round(node.image.width) }
      : {}),
    ...(node.image.height
      ? { originalImageHeight: Math.round(node.image.height) }
      : {}),
    ...(node.attributes?.alt ? { altText: node.attributes.alt } : {}),
  };
}

// Caminho estrutural de cada texto/imagem na árvore, na ordem em
// que a emissão emite (texto mesclado consome uma entrada só). É a
// chave que alinha símbolo e instância mesmo quando uma repetição
// falta: alinhar por ordem deslocava todos os texts.
function structuralPaths(
  node: CaptureNode,
  path: string,
  texts: Map<string, string>,
  images: Map<string, CaptureNode>,
  hidden?: Map<string, boolean>,
): void {
  hidden?.set(path, !!node.hidden);
  const runs = collectTextRuns(node);
  if (runs) {
    texts.set(path, joinTextRuns(runs).characters);
    if (node.image) images.set(path, node);
    return;
  }
  // Espelho da emissão: filhos efetivos (span sintético incluso,
  // gráfico reconhecido sem span de rótulos) e mesmo índice que
  // box.children usa no currentPath. Alinhar por node.children ou
  // por ordem de emissão deslocava todos os textos depois do
  // gráfico — Run/DATA em tela pt e formulário fora de ordem.
  const children = effectiveChildren(node);
  const syntheticText = children.some(
    (child) => !node.children.includes(child),
  );
  if (isTextLeaf(node)) texts.set(path, node.text ?? "");
  else if (node.text && node.tag !== "img" && !syntheticText)
    texts.set(`${path}/#text`, node.text);
  if (node.image) images.set(path, node);
  children.forEach((child, index) => {
    structuralPaths(
      child,
      `${path}/${child.tag}.${child.classes[0] ?? ""}[${index}]`,
      texts,
      images,
      hidden,
    );
  });
}

// Filho de Auto Layout: absoluto sai do fluxo, align-self proprio
// quando difere do pai e grow vira stackChildPrimaryGrow.
interface ChildLayout {
  alignSelf?: string;
  absolute?: boolean;
  grow?: boolean;
  /** Margem primaria alem do spacing: wrapper margin em fluxo. */
  extraPrimary?: number;
  /** Offset contrario pequeno (respiro de rotulo): wrapper margin. */
  extraCounter?: number;
  /** Linha do wrap: inicio/tamanho no eixo contrario. */
  lineCounterStart?: number;
  lineCounterSize?: number;
}

function applyFlexChild(
  fields: FigNodeChange,
  node: CaptureNode,
  parentFlex: "row" | "column" | undefined,
  childLayout?: ChildLayout,
): void {
  if (!parentFlex) return;
  if (childLayout?.absolute || isAbsolute(node)) {
    fields.stackPositioning = "ABSOLUTE";
    return;
  }
  if (childLayout?.alignSelf)
    fields.stackChildAlignSelf = childLayout.alignSelf;
  if (childLayout?.grow) fields.stackChildPrimaryGrow = 1;
  const grow = Number(node.styles["flex-grow"]) || 0;
  if (grow > 0) fields.stackChildPrimaryGrow = grow;
}

// Auto Layout sempre onde puder (Bruno, 2026-12-29): o plano so
// liga stackMode quando a simulacao do Figma (padding, gap,
// justify, align, wrap) reproduz a geometria capturada dos
// filhos em fluxo dentro da tolerancia. Container cuja geometria
// o Auto Layout deslocaria (overlap, ordem de pintura, reverse,
// transform) fica absoluto — fidelidade manda. Absoluto e
// sintetico saem do fluxo com stackPositioning=ABSOLUTE.
interface AutoLayoutPlan {
  fields: FigNodeChange;
  direction: "row" | "column";
  childLayout: Map<PlacedChild, ChildLayout>;
  counterStart: number;
  counterSize: number;
}

const AUTO_LAYOUT_TOLERANCE = 1.6;

function autoLayoutPlan(
  node: CaptureNode,
  size: Size,
  box: Box,
): AutoLayoutPlan | null {
  const display = (node.styles.display ?? "block").trim().toLowerCase();
  if (["none", "contents", "table-cell"].includes(display)) return null;
  // Tabela e fluxo: table/tbody empilham linhas, tr enfileira
  // celulas (gabarito do site: table+table-row-group+table-row).
  const tableColumn = display === "table" || display === "table-row-group";
  const tableRow = display === "table-row";
  const flex = display === "flex" || display === "inline-flex";
  const grid = display === "grid" || display === "inline-grid";
  const directionCss = (node.styles["flex-direction"] ?? "row").trim();
  if (flex && directionCss.endsWith("reverse")) return null;
  if ((node.styles["flex-wrap"] ?? "").includes("reverse")) return null;
  if ((node.styles.direction ?? "").trim() === "rtl" && flex) return null;

  const childLayout = new Map<PlacedChild, ChildLayout>();
  const flow: PlacedChild[] = [];
  for (const child of box.children) {
    const styles = child.node.styles;
    const transform = (styles.transform ?? "none").trim();
    const outOfFlow =
      isAbsolute(child.node) ||
      (styles.float !== undefined && styles.float !== "none") ||
      (transform !== "" && transform !== "none");
    if (outOfFlow) {
      childLayout.set(child, { absolute: true });
      continue;
    }
    if (Number(styles.order) !== 0 && styles.order !== undefined) return null;
    const position = (styles.position ?? "static").trim();
    if (
      position === "relative" &&
      [styles.top, styles.left, styles.right, styles.bottom].some(
        (value) =>
          value !== undefined && value.trim() !== "auto" && px(value) !== 0,
      )
    )
      return null;
    flow.push(child);
  }
  const visible = flow.filter((child) => !child.node.hidden);
  if (!visible.length) return null;
  // Ordem de pintura CSS diferente da ordem de fluxo: no Figma
  // a camada do auto layout e a ordem dos filhos, entao o plano
  // inverteria a pintura (z-index divergente -> frame livre).
  for (let i = 1; i < visible.length; i++) {
    const prev = visible[i - 1] as PlacedChild;
    const curr = visible[i] as PlacedChild;
    if (paintOrderKey(curr.node) < paintOrderKey(prev.node)) return null;
  }

  const borderWidth = (side: Side): number =>
    borderSidesOf(node.styles).find((entry) => entry.side === side)?.width ?? 0;
  const pad = {
    top: borderWidth("top") + paddingSide(node, "top", size.width),
    right: borderWidth("right") + paddingSide(node, "right", size.width),
    bottom: borderWidth("bottom") + paddingSide(node, "bottom", size.width),
    left: borderWidth("left") + paddingSide(node, "left", size.width),
  };
  const gapParts = splitSpaces(node.styles.gap ?? "");
  const gapValue = (raw: string | undefined): number =>
    Math.max(0, px(raw, { base: size.width }) ?? 0);
  const rowGap = gapValue(node.styles["row-gap"] ?? gapParts[0]);
  const columnGap = gapValue(
    node.styles["column-gap"] ?? gapParts[1] ?? gapParts[0],
  );

  const justifyOf = (raw: string | undefined): string | null => {
    const value = (raw ?? "")
      .trim()
      .toLowerCase()
      .replace(/^safe /, "");
    if (
      [
        "",
        "normal",
        "start",
        "flex-start",
        "self-start",
        "left",
        "stretch",
      ].includes(value)
    )
      return "MIN";
    if (value === "center") return "CENTER";
    if (["end", "flex-end", "self-end", "right"].includes(value)) return "MAX";
    if (value === "space-between") return "SPACE_BETWEEN";
    if (value === "space-around") return "SPACE_AROUND";
    if (value === "space-evenly") return "SPACE_EVENLY";
    return null;
  };
  const alignOf = (raw: string | undefined): string | null => {
    const value = (raw ?? "")
      .trim()
      .toLowerCase()
      .replace(/^safe /, "");
    if (["", "normal", "stretch"].includes(value)) return "STRETCH";
    if (["start", "flex-start", "self-start"].includes(value)) return "MIN";
    if (value === "center") return "CENTER";
    if (["end", "flex-end", "self-end"].includes(value)) return "MAX";
    if (value === "baseline") return "BASELINE";
    return null;
  };
  const unique = (values: (string | null)[]): string[] => [
    ...new Set(values.filter((value): value is string => value !== null)),
  ];

  type Candidate = { direction: "row" | "column"; wrap: boolean };
  const candidates: Candidate[] = tableColumn
    ? [{ direction: "column", wrap: false }]
    : tableRow
      ? [{ direction: "row", wrap: false }]
      : flex
        ? [
            {
              direction: directionCss.startsWith("column") ? "column" : "row",
              wrap: (node.styles["flex-wrap"] ?? "").trim() === "wrap",
            },
          ]
        : grid
          ? [
              // Coluna de grid nao e wrap: item alem das colunas
              // vai pra proxima linha, mas linha unica nao refluia
              // pra baixo se o container encolher 1-2px (grade
              // 545+545 em 1088 quebrava a segunda coluna pra
              // baixo do preview, print do Bruno 2026-12-29).
              // Multiplas linhas nao casam no nowrap e caem no wrap.
              { direction: "row", wrap: false },
              { direction: "row", wrap: true },
              { direction: "column", wrap: false },
            ]
          : [
              { direction: "column", wrap: false },
              { direction: "row", wrap: true },
              { direction: "row", wrap: false },
            ];

  for (const candidate of candidates) {
    const row = candidate.direction === "row";
    const primarySize = row ? size.width : size.height;
    const counterSize = row ? size.height : size.width;
    const startOf = (child: PlacedChild): number => (row ? child.x : child.y);
    const counterStartOf = (child: PlacedChild): number =>
      row ? child.y : child.x;
    const primaryOf = (child: PlacedChild): number =>
      row ? child.box.width : child.box.height;
    const counterOf = (child: PlacedChild): number =>
      row ? child.box.height : child.box.width;
    // Block/tabela: margem do primeiro/ultimo filho vira padding
    // do container no Figma (nao existe margem por filho). So
    // absorve offset alem do padding declarado; flex/grid mantem
    // o padding do CSS, onde offset e justify/align.
    const absorbMargin = !flex && !grid && !candidate.wrap;
    const firstStart = Math.min(...visible.map(startOf));
    const lastEnd = Math.max(
      ...visible.map((child) => startOf(child) + primaryOf(child)),
    );
    const padPrimaryStart = absorbMargin
      ? Math.max(row ? pad.left : pad.top, firstStart)
      : row
        ? pad.left
        : pad.top;
    const padPrimaryEnd = absorbMargin
      ? Math.max(row ? pad.right : pad.bottom, primarySize - lastEnd)
      : row
        ? pad.right
        : pad.bottom;
    const padCounterStart = row ? pad.top : pad.left;
    const padCounterEnd = row ? pad.bottom : pad.right;
    const innerPrimary = primarySize - padPrimaryStart - padPrimaryEnd;
    const innerCounter = counterSize - padCounterStart - padCounterEnd;
    if (innerPrimary <= 0 || innerCounter <= 0) continue;

    // Linhas do wrap agrupadas pela geometria capturada; o Figma
    // quebra pela largura, entao o agrupamento precisa ser o que
    // a quebra gulosa produziria. Linha e sobreposicao no eixo
    // contrario, nao topo igual: align-items:center poe filhos de
    // alturas diferentes com topos diferentes na mesma linha
    // (pg-topo/editor-abas ficavam sem auto layout). Wrap de uma
    // linha so tambem e wrap: o CSS declara a quebra, ela so nao
    // aconteceu nesta largura (Bruno, 2026-12-29).
    const lines: PlacedChild[][] = [];
    if (candidate.wrap) {
      for (const child of visible) {
        const line = lines[lines.length - 1];
        const lineStart = line
          ? Math.min(...line.map(counterStartOf))
          : Number.POSITIVE_INFINITY;
        const lineEnd = line
          ? Math.max(
              ...line.map((entry) => counterStartOf(entry) + counterOf(entry)),
            )
          : Number.NEGATIVE_INFINITY;
        const childStart = counterStartOf(child);
        const childEnd = childStart + counterOf(child);
        if (
          line &&
          Math.min(lineEnd, childEnd) - Math.max(lineStart, childStart) >
            AUTO_LAYOUT_TOLERANCE
        )
          line.push(child);
        else lines.push([child]);
      }
    } else lines.push(visible);

    const derivedSpacing = (): number | null => {
      const gaps: number[] = [];
      for (const line of lines)
        for (let i = 1; i < line.length; i++)
          gaps.push(
            startOf(line[i] as PlacedChild) -
              (startOf(line[i - 1] as PlacedChild) +
                primaryOf(line[i - 1] as PlacedChild)),
          );
      if (!gaps.length) return null;
      gaps.sort((a, b) => a - b);
      return gaps[Math.floor(gaps.length / 2)] ?? null;
    };
    const derivedCounterSpacing = (): number | null => {
      if (lines.length < 2) return null;
      const gaps: number[] = [];
      for (let i = 1; i < lines.length; i++) {
        const previous = lines[i - 1] as PlacedChild[];
        const line = lines[i] as PlacedChild[];
        const previousEnd =
          Math.min(...previous.map(counterStartOf)) +
          Math.max(...previous.map(counterOf));
        gaps.push(Math.min(...line.map(counterStartOf)) - previousEnd);
      }
      gaps.sort((a, b) => a - b);
      return gaps[Math.floor(gaps.length / 2)] ?? null;
    };
    const minSpacing = (): number | null => {
      const gaps: number[] = [];
      for (const line of lines)
        for (let i = 1; i < line.length; i++)
          gaps.push(
            startOf(line[i] as PlacedChild) -
              (startOf(line[i - 1] as PlacedChild) +
                primaryOf(line[i - 1] as PlacedChild)),
          );
      return gaps.length ? Math.min(...gaps) : null;
    };
    const spacingCandidates = [
      ...new Set(
        [row ? columnGap : rowGap, derivedSpacing(), minSpacing()]
          .filter((value): value is number => value !== null && value >= -0.01)
          .map((value) => Math.max(0, value)),
      ),
    ];
    const counterSpacingCandidates = [
      ...new Set(
        [row ? rowGap : columnGap, derivedCounterSpacing()]
          .filter((value): value is number => value !== null && value >= -0.01)
          .map((value) => Math.max(0, value)),
      ),
    ];
    const justifyCandidates = unique([
      justifyOf(
        row
          ? node.styles["justify-content"]
          : (node.styles["justify-content"] ?? node.styles["align-content"]),
      ),
      "MIN",
      "CENTER",
      "MAX",
      "SPACE_BETWEEN",
      "SPACE_AROUND",
      "SPACE_EVENLY",
    ]);
    const alignCandidates = unique([
      alignOf(
        row
          ? (node.styles["align-items"] ?? node.styles["place-items"])
          : (node.styles["align-items"] ??
              node.styles["justify-items"] ??
              node.styles["place-items"]),
      ),
      "MIN",
      "CENTER",
      "MAX",
      "STRETCH",
    ]);
    const contentCandidates = unique([
      justifyOf(node.styles["align-content"]),
      "MIN",
      "CENTER",
      "MAX",
      "SPACE_BETWEEN",
      "SPACE_AROUND",
      "SPACE_EVENLY",
    ]);

    // Justify/align declarados no CSS primeiro: spacing 0 com
    // space-between inventado reproduzia a geometria de um block
    // com gap derivado e matava o hug (folga falsa). Margin auto
    // no flex (computed vira px) empurra o filho pra borda: no
    // Figma quem absorve a folga e o irmao anterior transparente
    // com grow, conteudo ancorado no inicio (pg-topo: titulo +
    // acoes a direita). So linha unica e justify MIN, e so
    // depois de esgotar spacing sem grow.
    for (const justify of justifyCandidates)
      for (const align of alignCandidates)
        for (const alignContent of candidate.wrap && lines.length > 1
          ? contentCandidates
          : ["MIN"])
          for (const growAt of justify === "MIN" && lines.length === 1
            ? [
                null,
                ...visible
                  .slice(1)
                  .map((_, index) => index + 1)
                  .filter((index) => {
                    const previous = visible[index - 1] as PlacedChild;
                    const background =
                      previous.node.styles["background-color"]?.trim();
                    return (
                      (background === undefined ||
                        background === "transparent" ||
                        background === "rgba(0, 0, 0, 0)") &&
                      !previous.node.styles["background-image"]
                    );
                  }),
              ]
            : [null])
            for (const spacing of justify === "MIN"
              ? [...spacingCandidates].sort((a, b) => b - a)
              : spacingCandidates)
              for (const counterSpacing of candidate.wrap
                ? counterSpacingCandidates
                : [row ? rowGap : columnGap]) {
                // Quebra gulosa do wrap precisa reproduzir as linhas.
                if (candidate.wrap) {
                  let greedyOk = true;
                  for (let i = 0; i < lines.length && greedyOk; i++) {
                    const line = lines[i] as PlacedChild[];
                    const total =
                      line.reduce((sum, child) => sum + primaryOf(child), 0) +
                      spacing * Math.max(0, line.length - 1);
                    if (
                      total > innerPrimary + AUTO_LAYOUT_TOLERANCE &&
                      line.length > 1
                    )
                      greedyOk = false;
                    const next = lines[i + 1]?.[0];
                    if (
                      next &&
                      total + spacing + primaryOf(next) <=
                        innerPrimary + AUTO_LAYOUT_TOLERANCE
                    )
                      greedyOk = false;
                  }
                  if (!greedyOk) continue;
                }
                const lineSizes = lines.map((line) =>
                  Math.max(...line.map(counterOf)),
                );
                const totalCounter =
                  lineSizes.reduce((sum, value) => sum + value, 0) +
                  counterSpacing * Math.max(0, lines.length - 1);
                const freeCounter = innerCounter - totalCounter;
                let counterCursor = padCounterStart;
                let counterExtra = 0;
                if (candidate.wrap) {
                  if (alignContent === "CENTER")
                    counterCursor += Math.max(0, freeCounter) / 2;
                  else if (alignContent === "MAX")
                    counterCursor += Math.max(0, freeCounter);
                  else if (alignContent === "SPACE_BETWEEN" && lines.length > 1)
                    counterExtra =
                      Math.max(0, freeCounter) / (lines.length - 1);
                  else if (alignContent === "SPACE_AROUND" && lines.length)
                    counterExtra = Math.max(0, freeCounter) / lines.length;
                  else if (alignContent === "SPACE_EVENLY")
                    counterExtra =
                      Math.max(0, freeCounter) / (lines.length + 1);
                  if (alignContent === "SPACE_AROUND")
                    counterCursor += counterExtra / 2;
                  if (alignContent === "SPACE_EVENLY")
                    counterCursor += counterExtra;
                }
                const alignSelf = new Map<PlacedChild, string>();
                const extraPrimary = new Map<PlacedChild, number>();
                const extraCounter = new Map<PlacedChild, number>();
                const lineOf = new Map<
                  PlacedChild,
                  { start: number; size: number }
                >();
                const freePrimaries: number[] = [];
                let matches = true;
                for (
                  let lineIndex = 0;
                  lineIndex < lines.length && matches;
                  lineIndex++
                ) {
                  const line = lines[lineIndex] as PlacedChild[];
                  // Linha unica de wrap estica pro eixo contrario
                  // inteiro (align-content normal): align-items
                  // posiciona dentro do container, nao da linha.
                  const lineSize =
                    candidate.wrap && lines.length > 1
                      ? (lineSizes[lineIndex] as number)
                      : innerCounter;
                  // Margem variavel (block/flex): spacing e o menor
                  // gap e o excedente de cada filho vira wrapper
                  // margin em fluxo, porque Figma nao tem margem
                  // por filho. So justify MIN sem wrap: distribuicao
                  // de folga nao se mistura com margem.
                  const lineExtras = line.map((child, index) => {
                    if (index === 0 || justify !== "MIN" || candidate.wrap)
                      return 0;
                    const previous = line[index - 1] as PlacedChild;
                    return Math.max(
                      0,
                      startOf(child) -
                        (startOf(previous) + primaryOf(previous)) -
                        spacing,
                    );
                  });
                  const totalPrimary =
                    line.reduce((sum, child) => sum + primaryOf(child), 0) +
                    spacing * Math.max(0, line.length - 1) +
                    lineExtras.reduce((sum, value) => sum + value, 0);
                  const freePrimary = innerPrimary - totalPrimary;
                  freePrimaries.push(freePrimary);
                  let cursor = padPrimaryStart;
                  let extra = 0;
                  if (justify === "CENTER")
                    cursor += Math.max(0, freePrimary) / 2;
                  else if (justify === "MAX")
                    cursor += Math.max(0, freePrimary);
                  else if (justify === "SPACE_BETWEEN" && line.length > 1)
                    extra = Math.max(0, freePrimary) / (line.length - 1);
                  else if (justify === "SPACE_AROUND" && line.length)
                    extra = Math.max(0, freePrimary) / line.length;
                  else if (justify === "SPACE_EVENLY")
                    extra = Math.max(0, freePrimary) / (line.length + 1);
                  if (justify === "SPACE_AROUND") cursor += extra / 2;
                  if (justify === "SPACE_EVENLY") cursor += extra;
                  for (const [childIndex, child] of line.entries()) {
                    lineOf.set(child, { start: counterCursor, size: lineSize });
                    const margin = lineExtras[childIndex] ?? 0;
                    if (margin > AUTO_LAYOUT_TOLERANCE)
                      extraPrimary.set(child, margin);
                    cursor += margin;
                    if (growAt === childIndex)
                      cursor += Math.max(0, freePrimary);
                    if (
                      Math.abs(startOf(child) - cursor) > AUTO_LAYOUT_TOLERANCE
                    ) {
                      matches = false;
                      break;
                    }
                    const offset = counterStartOf(child) - counterCursor;
                    const ownAlign = alignOf(child.node.styles["align-self"]);
                    const tries = unique([
                      ownAlign && ownAlign !== "STRETCH" ? ownAlign : null,
                      align,
                      "MIN",
                      "CENTER",
                      "MAX",
                      "STRETCH",
                    ]);
                    let childAlign: string | null = null;
                    for (const option of tries) {
                      const expected =
                        option === "CENTER"
                          ? (lineSize - counterOf(child)) / 2
                          : option === "MAX"
                            ? lineSize - counterOf(child)
                            : 0;
                      if (
                        Math.abs(offset - expected) <= AUTO_LAYOUT_TOLERANCE &&
                        (option !== "STRETCH" ||
                          Math.abs(counterOf(child) - lineSize) <=
                            AUTO_LAYOUT_TOLERANCE)
                      ) {
                        childAlign = option;
                        break;
                      }
                    }
                    if (!childAlign) {
                      // Respiro contrario pequeno (label inset 2px)
                      // nao casa align nenhum: wrapper margin com
                      // padding contrario preserva a posicao exata.
                      if (offset > 0 && offset <= 8) {
                        childAlign = "MIN";
                        extraCounter.set(child, offset);
                      } else {
                        matches = false;
                        break;
                      }
                    }
                    if (childAlign !== align || childAlign === "STRETCH")
                      alignSelf.set(child, childAlign);
                    cursor += primaryOf(child) + spacing + extra;
                  }
                  counterCursor += lineSize + counterSpacing + counterExtra;
                }
                if (!matches) continue;
                // Hug (RESIZE_TO_FIT) so no eixo em que o conteudo
                // preenche exato o tamanho capturado (Bruno,
                // 2026-12-29: envolver conteudo, nao altura fixa):
                // folga distribuida por justify/align-content ou
                // altura/largura fixa do CSS encolheria no hug.
                // Wrap nunca abraça o eixo primario — e a largura
                // fixa que decide a quebra. Filho com flex-grow
                // tambem nao: o tamanho dele nasce do container.
                // Sizing por eixo do CSS (issue #55 bloco 5):
                // container block preenche a largura (fill), nao
                // abraça so porque o conteudo coincidiu com a
                // largura capturada; altura abraça. Inline-flex/
                // grid abraça os dois. Hug so no eixo hug E com
                // conteudo preenchendo exato (folga de justify/
                // min-height encolheria no resize-to-fit).
                const sizing = deriveAxisSizing(node);
                const primaryAxis = row ? sizing.width : sizing.height;
                const counterAxis = row ? sizing.height : sizing.width;
                const hugPrimary =
                  primaryAxis === "hug" &&
                  !candidate.wrap &&
                  freePrimaries.every(
                    (free) => Math.abs(free) <= AUTO_LAYOUT_TOLERANCE,
                  ) &&
                  !visible.some(
                    (child) => Number(child.node.styles["flex-grow"]) > 0,
                  );
                const hugCounter =
                  counterAxis === "hug" &&
                  Math.abs(freeCounter) <= AUTO_LAYOUT_TOLERANCE;
                const layout = new Map(childLayout);
                for (const child of flow) {
                  const own = alignSelf.get(child);
                  const margin = extraPrimary.get(child);
                  const counterMargin = extraCounter.get(child);
                  if (own || margin || counterMargin) {
                    const line = lineOf.get(child);
                    layout.set(child, {
                      ...(own ? { alignSelf: own } : {}),
                      ...(margin ? { extraPrimary: margin } : {}),
                      ...(counterMargin ? { extraCounter: counterMargin } : {}),
                      ...(line
                        ? {
                            lineCounterStart: line.start,
                            lineCounterSize: line.size,
                          }
                        : {}),
                    });
                  }
                }
                if (growAt !== null) {
                  const previous = visible[growAt - 1] as PlacedChild;
                  layout.set(previous, {
                    ...layout.get(previous),
                    grow: true,
                  });
                }
                // bordersTakeSpace (stroke uniforme): o Figma ja
                // recua o conteudo pela borda no relayout, entao o
                // padding emitido e so o padding CSS/margem alem
                // dela. Somar a borda aqui contava duas vezes:
                // filho fill encolhia 2px (grade 1090 -> 1088 no
                // print do Bruno, 2026-12-29) e a segunda coluna
                // quebrava pra baixo. A simulacao acima segue com
                // borda+padding, que e a geometria capturada.
                const uniform = uniformBorder(borderSidesOf(node.styles));
                const strokeInset =
                  uniform &&
                  !/transparent|rgba\(0,\s*0,\s*0,\s*0\)/.test(
                    (uniform.colorRaw ?? "").trim().toLowerCase(),
                  )
                    ? uniform.width
                    : 0;
                const emittedPad = (value: number): number =>
                  Math.max(0, value - strokeInset);
                return {
                  direction: candidate.direction,
                  childLayout: layout,
                  counterStart: padCounterStart,
                  counterSize: innerCounter,
                  fields: {
                    stackMode: row ? "HORIZONTAL" : "VERTICAL",
                    stackWrap: candidate.wrap ? "WRAP" : "NO_WRAP",
                    stackSpacing: spacing,
                    ...(candidate.wrap
                      ? { stackCounterSpacing: counterSpacing }
                      : {}),
                    stackHorizontalPadding: emittedPad(
                      row ? padPrimaryStart : padCounterStart,
                    ),
                    stackVerticalPadding: emittedPad(
                      row ? padCounterStart : padPrimaryStart,
                    ),
                    stackPaddingRight: emittedPad(
                      row ? padPrimaryEnd : padCounterEnd,
                    ),
                    stackPaddingBottom: emittedPad(
                      row ? padCounterEnd : padPrimaryEnd,
                    ),
                    stackPrimarySizing: hugPrimary ? "RESIZE_TO_FIT" : "FIXED",
                    stackCounterSizing: hugCounter ? "RESIZE_TO_FIT" : "FIXED",
                    stackPrimaryAlignItems: justify,
                    stackCounterAlignItems: align === "STRETCH" ? "MIN" : align,
                    stackCounterAlignContent:
                      alignContent === "SPACE_BETWEEN"
                        ? "SPACE_BETWEEN"
                        : "AUTO",
                    stackLayoutVersion: 1,
                  },
                };
              }
  }
  return null;
}

// ---------------------------------------------------------------------
// Emissão de um nó (e da subárvore)
// ---------------------------------------------------------------------

function textLines(characters: string): FigNodeChange[] {
  return characters.split("\n").map(() => ({
    lineType: "PLAIN",
    styleId: 0,
    indentationLevel: 0,
    sourceDirectionality: "AUTO",
    listStartOffset: 0,
    isFirstLineOfList: false,
  }));
}

// Instância só quando o tamanho capturado bate com o símbolo:
// modelo capturado no wide instancedo no mobile renderizava layout
// de computador espremido em largura de celular. Tamanho diferente
// expande com a geometria capturada daquela tela.
function emitInstance(
  ctx: EmitContext,
  node: CaptureNode,
  parent: FigGuidParts,
  index: number,
  x: number,
  y: number,
  box: Box,
  expand: boolean,
  parentFlex: "row" | "column" | undefined,
  childLayout?: ChildLayout,
): Size | null {
  const symbol = node.component ? ctx.symbols.get(node.component) : undefined;
  const faithful =
    symbol &&
    Math.abs(box.width - symbol.size.width) <= 8 &&
    Math.abs(box.height - symbol.size.height) <= 8;
  if (!symbol || !faithful || expand) return null;
  const size = { width: box.width, height: box.height };
  const fields = commonFields(
    ctx,
    parent,
    index,
    "INSTANCE",
    symbol.name,
    size,
    x,
    y,
    !node.hidden,
  );
  // Overrides alinhados por caminho estrutural: texto, imagem e
  // visibilidade da instância onde diferem do símbolo. O símbolo
  // guarda o estado do modelo (menu fechado, painel inativo);
  // instância em outro estado liga/desliga via override visible.
  const instanceTexts = new Map<string, string>();
  const instanceImages = new Map<string, CaptureNode>();
  const instanceHidden = new Map<string, boolean>();
  structuralPaths(
    node,
    `${node.tag}.${node.classes[0] ?? ""}`,
    instanceTexts,
    instanceImages,
    instanceHidden,
  );
  const overridesByGuid = new Map<string, FigNodeChange>();
  const overrideFor = (guid: FigGuidParts): FigNodeChange => {
    const key = JSON.stringify(guid);
    let existing = overridesByGuid.get(key);
    if (!existing) {
      existing = { guid, phase: "CREATED" };
      overridesByGuid.set(key, existing);
    }
    return existing;
  };
  for (const symbolText of symbol.texts) {
    const replacement = instanceTexts.get(symbolText.path);
    if (replacement !== undefined && replacement !== symbolText.characters) {
      overrideFor(symbolText.guid).textData = {
        characters: replacement.replaceAll("\0", ""),
        lines: textLines(replacement),
      };
    }
  }
  for (const symbolImage of symbol.images) {
    const imageNode = instanceImages.get(symbolImage.path);
    if (imageNode?.image && imageNode.image.src !== symbolImage.src) {
      const paint = imagePaint(ctx, imageNode);
      if (paint) overrideFor(symbolImage.guid).fillPaints = [paint];
    }
  }
  for (const symbolNode of symbol.nodes) {
    const hidden = instanceHidden.get(symbolNode.path);
    if (hidden !== undefined && hidden !== symbolNode.hidden)
      overrideFor(symbolNode.guid).visible = !hidden;
  }
  fields.symbolData = {
    symbolID: symbol.guid,
    symbolOverrides: [...overridesByGuid.values()],
    uniformScaleFactor: 1,
  };
  fields.frameMaskDisabled = true;
  const instanceScroll = scrollBehaviorOf(node);
  if (instanceScroll) fields.scrollBehavior = instanceScroll;
  applyFlexChild(fields, node, parentFlex, childLayout);
  if (ctx.collectingNodes && ctx.currentPath)
    ctx.collectingNodes.push({
      guid: fields.guid as FigGuidParts,
      path: ctx.currentPath,
      hidden: !!node.hidden,
    });
  ctx.nodes.push(fields);
  return size;
}

// Transform CSS (rotate/scale/translate) vira matriz em volta do
// centro da caixa — terminal inclinado do hero não sai reto.
function applyCssTransform(
  fields: FigNodeChange,
  node: CaptureNode,
  size: Size,
  x: number,
  y: number,
): void {
  const transformCss = node.styles.transform;
  if (!transformCss || transformCss === "none") return;
  // x/y são o canto do AABB capturado; o centro do AABB é o centro
  // da caixa sem rotação.
  const offsetX = node.rect ? (node.rect.width - size.width) / 2 : 0;
  const offsetY = node.rect ? (node.rect.height - size.height) / 2 : 0;
  const centerX = size.width / 2;
  const centerY = size.height / 2;
  const place = (
    m00: number,
    m01: number,
    m10: number,
    m11: number,
    tx: number,
    ty: number,
  ): void => {
    fields.transform = {
      m00,
      m01,
      m02: clampFinite(
        x + offsetX + tx + centerX - (m00 * centerX + m01 * centerY),
      ),
      m10,
      m11,
      m12: clampFinite(
        y + offsetY + ty + centerY - (m10 * centerX + m11 * centerY),
      ),
    };
  };
  const matrixCss = transformCss.match(/matrix(3d)?\(([^)]+)\)/);
  if (matrixCss) {
    // Computed transform: projeta a parte 2x2 como afim em volta do
    // centro. matrix3d é column-major; anel rotateX(66deg) vira a
    // elipse fina que o site mostra em vez de círculo escuro cheio.
    const values = (matrixCss[2] ?? "").split(",").map(Number);
    const is3d = matrixCss[1] === "3d";
    const m00 = values[0] ?? 1;
    const m10 = values[1] ?? 0;
    const m01 = is3d ? (values[4] ?? 0) : (values[2] ?? 0);
    const m11 = is3d ? (values[5] ?? 1) : (values[3] ?? 1);
    // O retângulo capturado já inclui a translação (setas do
    // carrossel com translate(-50%,-50%)); somar de novo deslocava
    // exatamente o valor da translação.
    const tx = node.rect ? 0 : is3d ? (values[12] ?? 0) : (values[4] ?? 0);
    const ty = node.rect ? 0 : is3d ? (values[13] ?? 0) : (values[5] ?? 0);
    place(m00, m01, m10, m11, tx, ty);
    return;
  }
  const scaleCss = transformCss.match(/scale\(([\d.]+)(?:,\s*([\d.]+))?\)/);
  const translate = transformCss.match(
    /translate(?:3d)?\((-?[\d.]+)(px|%)?(?:,\s*(-?[\d.]+)(px|%)?)?/,
  );
  const translateY = transformCss.match(/translateY\((-?[\d.]+)(px|%)?\)/);
  const translateX = transformCss.match(/translateX\((-?[\d.]+)(px|%)?\)/);
  const angle = rotationOf(node);
  const scaleX = scaleCss ? Number(scaleCss[1]) : 1;
  const scaleY = scaleCss ? Number(scaleCss[2] ?? scaleCss[1]) : 1;
  const resolveTranslate = (
    match: RegExpMatchArray | null,
    amountIndex: number,
    unitIndex: number,
    basis: number,
  ): number =>
    match
      ? match[unitIndex] === "%"
        ? (Number(match[amountIndex] ?? 0) / 100) * basis
        : Number(match[amountIndex] ?? 0)
      : 0;
  const tx = translate
    ? resolveTranslate(translate, 1, 2, size.width)
    : resolveTranslate(translateX, 1, 2, size.width);
  const ty = translate
    ? resolveTranslate(translate, 3, 4, size.height)
    : resolveTranslate(translateY, 1, 2, size.height);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  place(cos * scaleX, -sin * scaleY, sin * scaleX, cos * scaleY, tx, ty);
}

interface ResolvedPaints {
  isSvgShape: boolean;
  currentColor: Rgba | null;
  currentRef: VariableRef | null;
  background: Rgba | null;
  backgroundRef: VariableRef | null;
  svgFill: Rgba | null;
  svgFillRef: VariableRef | null;
  gradient: FigPaint | null;
  gradients: FigPaint[];
  /** Grade de pontinhos: substitui o gradiente esticado. */
  pattern: BackgroundPattern | null;
  image: FigPaint | null;
  borderColor: Rgba | null;
  borderRef: VariableRef | null;
  borderWidth: number;
  /** Lados não-uniformes: faixas sintéticas border-<lado>. */
  borderSides: ResolvedBorderSide[];
}

interface ResolvedBorderSide extends BorderSide {
  color: Rgba;
  ref: VariableRef | null;
}

// Paints ligados às variáveis do theme (colorVar): var(--x)
// explícito ou cor literal inequívoca NO MODO DA TELA. Texto,
// fundo, fill de svg e borda/stroke seguem a mesma regra;
// currentcolor herda o vínculo do color.
//
// A captura entrega o computed style inteiro, e fill/stroke existem
// em TODO elemento HTML (fill preto e stroke-width 1px são padrão):
// fill padrão sobrescrevia o background-color e stroke-width padrão
// inventava borda. fill/stroke só valem em forma SVG (o <svg> raiz
// e <g> são contêineres); fundo transparente não vira paint preto;
// borda só com estilo e largura reais.
function resolvePaints(
  ctx: EmitContext,
  node: CaptureNode,
  size: Size,
  fields: FigNodeChange,
): ResolvedPaints {
  const isSvgShape = SVG_SHAPE_TAGS.has(node.tag);
  const visibleOnly = (color: Rgba | null): Rgba | null =>
    color && color.a <= 0 ? null : color;
  const isCurrentColor = (value: string | undefined): boolean =>
    value?.trim().toLowerCase() === "currentcolor";
  const constant = (prop: string): boolean =>
    node.constantColors?.includes(prop) ?? false;

  const currentColor = styleColor(ctx, node.styles.color);
  const currentRef = variableForPaint(
    ctx,
    node.styles.color,
    currentColor,
    "text",
    constant("color"),
  );
  const backgroundRaw = node.styles["background-color"];
  const background = visibleOnly(
    isCurrentColor(backgroundRaw)
      ? currentColor
      : styleColor(ctx, backgroundRaw),
  );
  const backgroundRef = isCurrentColor(backgroundRaw)
    ? currentRef
    : variableForPaint(
        ctx,
        backgroundRaw,
        background,
        "background",
        constant("background-color"),
      );
  const svgFill = !isSvgShape
    ? null
    : visibleOnly(
        node.styles.fill?.trim().toLowerCase() === "none"
          ? null
          : isCurrentColor(node.styles.fill)
            ? currentColor
            : styleColor(ctx, node.styles.fill),
      );
  const svgFillRef = isCurrentColor(node.styles.fill)
    ? currentRef
    : variableForPaint(ctx, node.styles.fill, svgFill, "svg", constant("fill"));
  const pattern = backgroundPatternOf(ctx, node.styles, size);
  const gradients =
    !pattern && node.styles["background-image"]
      ? gradientPaints(ctx, node.styles["background-image"], size)
      : [];
  const gradient = gradients[0] ?? null;
  const image = node.image ? imagePaint(ctx, node) : null;
  if (image && ctx.collectingImages)
    ctx.collectingImages.push({
      guid: fields.guid as FigGuidParts,
      path: ctx.currentPath ?? ctx.imagePathQueue?.shift() ?? "",
      src: node.image?.src ?? "",
    });

  // Borda HTML por lado (borderSidesOf): uniforme nos 4 lados
  // vira stroke do frame; parcial ou diferente vira faixa
  // sintética por lado, sem stroke inventado nos lados sem borda.
  // Stroke SVG: stroke diferente de none E stroke-width > 0.
  const sides = isSvgShape ? [] : borderSidesOf(node.styles);
  const uniform = uniformBorder(sides);
  const resolveSideColor = (
    raw: string | undefined,
  ): { color: Rgba | null; ref: VariableRef | null } => {
    const color = visibleOnly(
      isCurrentColor(raw) ? currentColor : styleColor(ctx, raw),
    );
    return {
      color,
      ref: isCurrentColor(raw)
        ? currentRef
        : variableForPaint(
            ctx,
            raw,
            color,
            "border",
            constant("border-color") || constant("stroke"),
          ),
    };
  };
  const borderSides: ResolvedBorderSide[] = uniform
    ? []
    : sides.flatMap((side) => {
        const { color, ref } = resolveSideColor(side.colorRaw);
        return color ? [{ ...side, color, ref }] : [];
      });
  const strokeRaw = node.styles.stroke;
  const strokeWidth = px(node.styles["stroke-width"]) ?? 0;
  const hasSvgStroke =
    isSvgShape &&
    strokeWidth > 0 &&
    strokeRaw?.trim().toLowerCase() !== "none" &&
    strokeRaw !== undefined;
  const borderRaw = uniform
    ? uniform.colorRaw
    : hasSvgStroke
      ? strokeRaw
      : undefined;
  const { color: borderColor, ref: borderRef } = resolveSideColor(borderRaw);
  // stroke-width de SVG está em unidades do viewBox: escala junto
  // com a geometria.
  const borderWidth = uniform
    ? uniform.width
    : hasSvgStroke
      ? strokeWidth * svgScale(ctx, node, size)
      : 0;
  return {
    isSvgShape,
    currentColor,
    currentRef,
    background,
    backgroundRef,
    svgFill,
    svgFillRef,
    gradient,
    gradients,
    pattern,
    image,
    borderColor,
    borderRef,
    borderWidth,
    borderSides,
  };
}

// Métrica de texto pra decidir auto-width: a caixa capturada é a
// largura exata no navegador; no Figma a mesma fonte mede um pouco
// mais larga e texto de uma linha (botão, pílula, tag) quebrava e
// cortava. Sem alargar a caixa (vazava badge/td no frame): quem
// absorve é o auto-resize WIDTH_AND_HEIGHT, que dimensiona pelo
// glifo real. Título/parágrafo quebra dentro da caixa do pai com
// auto-resize de altura, sem folga horizontal.
interface TextMetrics {
  size: Size;
  // Caixa de conteúdo (size menos padding): é nela que o TEXT
  // inset vive e que o auditor mede linhas — métrica na caixa
  // cheia contava padding como linha de texto (grafo-status:
  // 57px cheios = 3 linhas, TEXT 39px = 2).
  contentWidth: number;
  contentHeight: number;
  fontPx: number;
  glyphWidth: number;
  singleLine: boolean;
  autoWidth: boolean;
  fontScale: number;
}

function textMetrics(
  node: CaptureNode,
  size: Size,
  isText: boolean,
  runs: TextRun[] | null,
): TextMetrics {
  const fontPx = px(node.styles["font-size"]) ?? 16;
  const estimatedWidth = (node.text?.trim().length ?? 0) * fontPx * 0.54;
  const tightBox = size.width > 0 && size.width < estimatedWidth * 1.18;
  const lineHeightPx = lineHeightOf(node);
  const joinedText = runs ? joinTextRuns(runs).characters : (node.text ?? "");
  const singleLine =
    isText &&
    !runs &&
    !joinedText.includes("\n") &&
    (node.styles["white-space"] === "nowrap" ||
      // Uma linha capturada só: WIDTH_AND_HEIGHT num parágrafo de
      // duas linhas faz o Figma expandi-lo pra uma linha mais larga
      // que o frame. Rótulo/botão com padding vertical mantém
      // auto-width quando os glifos cabem numa linha; a estimativa
      // de um parágrafo passa longe. A permissão do rótulo com
      // padding exige paint de caixa próprio (botão/pílula/tag):
      // título de duas linhas sem paint é texto quebrado, não
      // rótulo — auto-width o desenrolava pra fora do frame.
      size.height <= lineHeightPx * 1.6 ||
      (size.height <= lineHeightPx * 2.4 &&
        estimatedWidth <= size.width * 1.3 &&
        // Rotulo de nav/botao: caixa alta pelo padding vertical
        // flex, texto curto de uma linha capturada. Exigir paint
        // proprio excluia link de header e encolhia a fonte.
        (hasOwnBoxPaint(node) ||
          joinedText.trim().split(/\s+/).filter(Boolean).length <= 3)));
  // Figma glyphs render wider than the browser fallback that was
  // captured (Inter/JetBrains often not loaded at capture time):
  // 2026-12-27 real import wrapped badge/logo/title inside boxes
  // that fit in Chromium. Estimate conservatively and shrink the
  // font to the captured box instead of letting HEIGHT grow over
  // the next section or WIDTH_AND_HEIGHT wrap at a hyphen.
  const glyphSafety = /mono|code|courier/i.test(fontOf(node).family)
    ? 1.04
    : 1.35;
  const glyphWidth =
    (joinedText.trim()
      ? estimatedTextWidth(node, joinedText.trim())
      : estimatedWidth) * glyphSafety;
  const autoWidth =
    singleLine &&
    (tightBox ||
      // Rótulo mono maiúsculo com letter-spacing senta exatamente na
      // borda da caixa no navegador; a métrica do Figma quebra.
      glyphWidth > size.width * 0.92 ||
      node.styles["white-space"] === "nowrap" ||
      // Rótulo mono curto com tracking: caixa HEIGHT na largura
      // capturada cortava o glifo mesmo com folga na estimativa —
      // o Figma soma tracking depois do último glifo.
      ((px(node.styles["letter-spacing"], { fontSize: fontPx }) ?? 0) > 0 &&
        (node.text?.trim().length ?? 0) <= 12 &&
        glyphWidth <= size.width * 1.3) ||
      hasOwnBoxPaint(node));
  const padX =
    paddingSide(node, "left", size.width) +
    paddingSide(node, "right", size.width);
  const contentWidth = Math.max(1, size.width - padX);
  const padY =
    paddingSide(node, "top", size.width) +
    paddingSide(node, "bottom", size.width);
  const contentHeight = Math.max(1, size.height - padY);
  // Medido manda (metodo BuilderIO figma-html): fonte sai no
  // tamanho capturado. Encolher tudo por estimativa deixava
  // titulo menor e header comprimido; nao encolher nada estoura
  // rotulo/paragrafo no gate de overflow (glifo do Figma mais
  // largo que o fallback capturado). Escala minima so onde o
  // glifo estimado nao cabe na caixa capturada: rotulo de uma
  // linha encolhe pra caber, multilinha encolhe so o bastante
  // pras linhas capturadas (rebalance reparte as palavras).
  let fontScale = 1;
  if (isText && joinedText.trim() && contentWidth > 0) {
    const font = fontOf(node);
    const tracking =
      px(node.styles["letter-spacing"], { fontSize: fontPx }) ?? 0;
    const estimate = (value: string) =>
      estimateTextWidthPx(value, fontPx, tracking, font.family, font.style);
    if (autoWidth) {
      // Rotulo de uma linha capturada e nowrap semantico:
      // WIDTH_AND_HEIGHT absorve diferenca de metrica; encolher
      // a fonte comprimia o header (12,32 -> 9,77-10,86).
      fontScale = 1;
    } else if (!node.attributes?.["data-briefingjs-reconhecido"]) {
      const capturedLines = Math.max(
        1,
        Math.round(contentHeight / Math.max(1, lineHeightPx)),
      );
      const words = joinedText.trim().split(/\s+/).filter(Boolean);
      // Greedy wrap igual ao gate: total/largura subestima a
      // ineficiencia da quebra por palavra (h1/p estouravam).
      let neededLines = 1;
      let current = 0;
      for (const word of words) {
        const wordWidth = estimate(word);
        const spaceWidth = current > 0 ? estimate(" ") : 0;
        if (current > 0 && current + spaceWidth + wordWidth > contentWidth) {
          neededLines++;
          current = wordWidth;
        } else current += spaceWidth + wordWidth;
        while (current > contentWidth) {
          neededLines++;
          current -= contentWidth;
        }
      }
      const widestWord = Math.max(...words.map((word) => estimate(word)), 0);
      // Quebra explicita capturada: escala e a da linha mais
      // larga (hero 593px estimados numa caixa de 557 = 0,94),
      // nao linhas capturadas/necessarias do greedy (4/6=0,66
      // encolhia o titulo pra 61px). Sem quebra, greedy manda.
      const segments = joinedText.trim().split("\n");
      const maxSegment =
        segments.length > 1
          ? Math.max(...segments.map((segment) => estimate(segment.trim())))
          : 0;
      const lineScale =
        maxSegment > contentWidth
          ? contentWidth / maxSegment
          : neededLines > capturedLines
            ? capturedLines / neededLines
            : 1;
      const wordScale =
        widestWord > contentWidth ? contentWidth / widestWord : 1;
      // Margem so quando encolhe: rebalance reparte e o greedy
      // do gate reestima; texto que cabe sai no tamanho medido.
      const rawScale = Math.min(lineScale, wordScale);
      fontScale = rawScale >= 1 ? 1 : Math.max(0.7, rawScale * 0.96);
    }
  }
  return {
    size,
    contentWidth,
    contentHeight,
    fontPx,
    glyphWidth,
    singleLine,
    autoWidth,
    fontScale,
  };
}

function emitTextFields(
  ctx: EmitContext,
  node: CaptureNode,
  fields: FigNodeChange,
  runs: TextRun[] | null,
  metrics: TextMetrics,
  paints: ResolvedPaints,
): void {
  const font = fontOf(node);
  const joined = runs ? joinTextRuns(runs) : null;
  // Editor/terminal reconhecido: o bundle guarda o modelo inteiro,
  // mas o desenho é o viewport — modelo todo em HEIGHT quebrava
  // linha, crescia sobre o painel SAÍDA e escondia código. Emite
  // só as linhas que cabem na caixa, em mono do editor, sem wrap.
  const recognized = node.attributes?.["data-briefingjs-reconhecido"];
  const editorViewport = recognized === "monaco" || recognized === "xterm";
  let characters = joined
    ? joined.characters
    : (node.text ?? "").replaceAll("\0", "");
  if (editorViewport && !joined) {
    const linePx = recognized === "monaco" ? 21 : 18;
    const maxLines =
      metrics.size.height > 0 && metrics.size.width > 0
        ? Math.max(1, Math.floor(metrics.size.height / linePx))
        : 0;
    // Folga de glifo: 0,6em exato deixava 1,8px numa caixa de
    // 384px e fallback de símbolo (—, ⇄) quebrava a linha sobre
    // o painel seguinte. Respiro lateral + avanço conservador.
    const maxChars = Math.max(
      8,
      Math.floor((metrics.size.width - 16) / (13 * 0.62)),
    );
    characters = characters
      .split("\n")
      .slice(0, maxLines)
      .map((line) => line.slice(0, maxChars))
      .join("\n");
    font.family = "Roboto Mono";
    font.style = figmaFontStyle(font.family, font.style);
    font.size = 13;
  }
  if (!editorViewport) font.size *= metrics.fontScale;
  let glyphShrink = 1;
  // Linha capturada colada na largura da caixa (titulo tablet:
  // 693px estimados numa caixa de 700) requebra no Figma, cuja
  // metrica e mais larga, e a linha extra cai sobre o bloco
  // seguinte. Margem de 3% (fonte 68,63) ainda requebrou no
  // Figma real: a metrica real e >3,1% mais larga que a
  // estimativa. Alvo 92% da caixa, mantendo as quebras.
  const glyphMargin = 0.92;
  if (!editorViewport && !metrics.autoWidth && characters.includes("\n")) {
    const tracking =
      px(node.styles["letter-spacing"], { fontSize: metrics.fontPx }) ?? 0;
    const widest = Math.max(
      ...characters
        .split("\n")
        .map((segment) =>
          estimateTextWidthPx(
            segment,
            font.size,
            tracking * metrics.fontScale,
            font.family,
            font.style,
          ),
        ),
    );
    if (widest > metrics.contentWidth * glyphMargin) {
      glyphShrink = (metrics.contentWidth * glyphMargin) / Math.max(1, widest);
      font.size *= glyphShrink;
    }
  }
  // Linha capturada que a métrica estimada da fonte emitida não
  // comporta na largura da caixa (caption medida em fallback,
  // emitida em Inter; h1 com span colorido cuja quebra implícita
  // não virou \n): rebalanceia as palavras nas linhas que a caixa
  // comporta (altura ÷ line-height), senão o Figma inventa linha
  // extra sobre o bloco seguinte. Quebra capturada além da altura
  // (fallback mais largo no CI: h1 wide com 6 quebras numa caixa
  // de 5 linhas, h2 en com 5 numa de 4) também rebalanceia: quem
  // manda é a caixa, não a contagem de quebras. Trocar espaço↔\n
  // preserva o comprimento e os offsets dos runs coloridos.
  if (!editorViewport && !metrics.autoWidth && characters.includes("\n")) {
    const capturedSegments = characters.split("\n").length;
    const capturedLines = Math.max(
      1,
      Math.round(metrics.contentHeight / lineHeightOf(node)),
    );
    const wordMatches = [...characters.matchAll(/\S+/g)];
    const singleSeparators = wordMatches.every((match, index) => {
      const start = match.index;
      if (index === 0) return start === 0;
      const previous = wordMatches[index - 1];
      if (!previous) return false;
      const separatorAt = previous.index + previous[0].length;
      return (
        start === separatorAt + 1 &&
        (characters[separatorAt] === " " || characters[separatorAt] === "\n")
      );
    });
    const lastWord = wordMatches.at(-1);
    const endsAtWord =
      lastWord !== undefined &&
      lastWord.index + lastWord[0].length === characters.length;
    // Rebalanceia só se a linha capturada estoura a largura
    // estimada (currentMax abaixo): quebra que cabe é medida e
    // fica intacta (titulo hero); a que estoura repartiria no
    // Figma inventando linha extra (overflow do build-check).
    if (
      singleSeparators &&
      endsAtWord &&
      capturedLines >= 2 &&
      wordMatches.length >= capturedLines
    ) {
      // Tracking que vai no .fig é o capturado × fontScale (campo
      // letterSpacing abaixo): medir a linha com o tracking
      // capturado e a fonte já encolhida subestima a largura —
      // h2.contato-titulo tablet·en "cabia" por 0,07px no emissor
      // e estourava 2px na métrica emitida que o auditor lê.
      const tracking =
        (px(node.styles["letter-spacing"], { fontSize: metrics.fontPx }) ?? 0) *
        metrics.fontScale;
      const widthOf = (value: string) =>
        estimateTextWidthPx(
          value,
          font.size,
          tracking,
          font.family,
          font.style,
        );
      const wordWidths = wordMatches.map((match) => widthOf(match[0]));
      const spaceWidth = widthOf(" ");
      const prefixWidths = [0];
      for (const wordWidth of wordWidths)
        prefixWidths.push((prefixWidths.at(-1) ?? 0) + wordWidth);
      const segmentWidth = (from: number, to: number): number =>
        (prefixWidths[to] ?? 0) -
        (prefixWidths[from] ?? 0) +
        spaceWidth * Math.max(0, to - from - 1);
      const currentMax = Math.max(
        ...characters.split("\n").map((segment) => widthOf(segment)),
      );
      const excessBreaks = capturedSegments > capturedLines;
      if (currentMax > metrics.contentWidth || excessBreaks) {
        // Partição em exatamente capturedLines linhas minimizando
        // a linha mais larga estimada (DP sobre as palavras).
        type Partition = { maxWidth: number; breaks: number[] };
        let partitions: (Partition | null)[] = wordMatches.map(
          (_match, index) => (index === 0 ? { maxWidth: 0, breaks: [] } : null),
        );
        partitions.push(null);
        for (let line = 0; line < capturedLines; line++) {
          const next: (Partition | null)[] = wordMatches.map(() => null);
          next.push(null);
          for (let from = 0; from < wordMatches.length; from++) {
            const base = partitions[from];
            if (!base) continue;
            const remainingLines = capturedLines - line - 1;
            for (
              let to = from + 1;
              to <= wordMatches.length - remainingLines;
              to++
            ) {
              const candidate: Partition = {
                maxWidth: Math.max(base.maxWidth, segmentWidth(from, to)),
                breaks:
                  to < wordMatches.length ? [...base.breaks, to] : base.breaks,
              };
              const existing = next[to];
              if (!existing || candidate.maxWidth < existing.maxWidth)
                next[to] = candidate;
            }
          }
          partitions = next;
        }
        const best = partitions[wordMatches.length];
        // Excesso de quebra só funde se a partição couber na
        // largura estimada; estouro de largura aceita qualquer
        // partição mais estreita que a capturada.
        const fitsBox =
          best !== null &&
          best !== undefined &&
          best.maxWidth <= metrics.contentWidth;
        if (
          best &&
          (fitsBox ||
            (currentMax > metrics.contentWidth && best.maxWidth < currentMax))
        ) {
          const breakWords = new Set(best.breaks);
          const chars = [...characters];
          wordMatches.forEach((match, index) => {
            if (index === 0) return;
            chars[match.index - 1] = breakWords.has(index) ? "\n" : " ";
          });
          characters = chars.join("");
          // Margem de glifo: particao estimada colada na largura
          // requebra no Figma pra linha extra sobre o bloco
          // seguinte. Mesmo alvo de 92% da quebra capturada;
          // acumula com o shrink anterior pro letter-spacing.
          if (best.maxWidth > metrics.contentWidth * glyphMargin) {
            const shrink =
              (metrics.contentWidth * glyphMargin) / Math.max(1, best.maxWidth);
            glyphShrink *= shrink;
            font.size *= shrink;
          }
        }
      }
    }
  }
  fields.fontName = { family: font.family, style: font.style, postscript: "" };
  fields.fontSize = font.size;
  const declaredLineHeight = px(node.styles["line-height"], {
    fontSize: font.size,
  });
  fields.lineHeight = editorViewport
    ? { value: recognized === "monaco" ? 21 : 18, units: "PIXELS" }
    : declaredLineHeight !== null && declaredLineHeight > 0
      ? declaredLineHeight < 4
        ? { value: declaredLineHeight * 100, units: "PERCENT" }
        : { value: declaredLineHeight * metrics.fontScale, units: "PIXELS" }
      : { value: 140, units: "PERCENT" };
  fields.letterSpacing = {
    value:
      (px(node.styles["letter-spacing"], { fontSize: metrics.fontPx }) ?? 0) *
      metrics.fontScale *
      glyphShrink,
    units: "PIXELS",
  };
  const alignment = node.styles["text-align"];
  fields.textAlignHorizontal =
    alignment === "center"
      ? "CENTER"
      : alignment === "right" || alignment === "end"
        ? "RIGHT"
        : alignment === "justify"
          ? "JUSTIFIED"
          : "LEFT";
  fields.textAlignVertical = "TOP";
  // NONE cortava: caixa fixa com métrica diferente quebrava
  // botão/pílula e truncava rodapé. Uma linha cresce pros lados;
  // multilinha/título cresce pra baixo na largura do pai.
  fields.textAutoResize = metrics.autoWidth ? "WIDTH_AND_HEIGHT" : "HEIGHT";
  // Rotulo de uma linha cujo glifo estimado nao cabe na caixa
  // inicial quebra no import (WIDTH_AND_HEIGHT nao resgata caixa
  // estreita). Encolhe a fonte o minimo pra caber, sem mover a
  // caixa (posicao capturada manda).
  let labelShrink = 1;
  if (metrics.autoWidth && !characters.includes("\n")) {
    const tracking =
      (px(node.styles["letter-spacing"], { fontSize: metrics.fontPx }) ?? 0) *
      metrics.fontScale;
    const glyph = estimateTextWidthPx(
      characters.trim(),
      font.size,
      tracking,
      font.family,
      font.style,
    );
    const sizeField = fields.size as { x: number; y: number } | undefined;
    if (sizeField && glyph > sizeField.x + 4) {
      const shrink = sizeField.x / glyph;
      labelShrink = shrink;
      font.size *= shrink;
      fields.fontSize = font.size;
      const spacing = fields.letterSpacing as { value: number };
      spacing.value *= shrink;
    }
  }
  fields.textCase =
    node.styles["text-transform"] === "uppercase"
      ? "UPPER"
      : node.styles["text-transform"] === "lowercase"
        ? "LOWER"
        : node.styles["text-transform"] === "capitalize"
          ? "TITLE"
          : "ORIGINAL";
  fields.textDecoration = node.styles["text-decoration"]?.includes("underline")
    ? "UNDERLINE"
    : node.styles["text-decoration"]?.includes("line-through")
      ? "STRIKETHROUGH"
      : "NONE";
  fields.autoRename = false;
  fields.fontVariantCommonLigatures = true;
  fields.fontVariantContextualLigatures = true;
  fields.fontVersion = "";
  fields.textUserLayoutVersion = 5;
  fields.textExplicitLayoutVersion = 1;
  fields.textBidiVersion = 1;
  fields.textTracking = 0;
  fields.emojiImageSet = "APPLE";
  fields.paragraphSpacing = 0;
  fields.paragraphIndent = 0;
  if (ctx.collectingTexts)
    ctx.collectingTexts.push({
      guid: fields.guid as FigGuidParts,
      path: ctx.currentPath ?? ctx.textPathQueue?.shift() ?? "",
      characters,
    });
  const textData: FigNodeChange = {
    characters,
    lines: textLines(characters),
  };
  if (joined && joined.ranges.length > 1) {
    // Runs coloridos: characterStyleIDs por unidade UTF-16, 0 =
    // estilo da camada, N = entrada N da tabela de overrides.
    // O fontSize do override e o que o Figma renderiza no run:
    // a escala efetiva do no (fontScale x margem de glifo x
    // encolhimento de rotulo) vale pros runs tambem. Override
    // so com fontScale deixava o titulo tablet em 70,06 com o
    // no em 65,10 e "util." requebrava sobre o paragrafo.
    const runScale = metrics.fontScale * glyphShrink * labelShrink;
    const ids = new Array<number>(characters.length).fill(0);
    const table: FigNodeChange[] = [];
    const seen = new Map<string, number>();
    for (const { start, end, run } of joined.ranges) {
      const runColor = styleColor(ctx, run.node.styles.color);
      const runRef = variableForPaint(
        ctx,
        run.node.styles.color,
        runColor,
        "text",
        run.node.constantColors?.includes("color"),
      );
      const runFont = fontOf(run.node);
      const sameAsBase =
        colorKey(runColor ?? {}) === colorKey(paints.currentColor ?? {}) &&
        runFont.family === font.family &&
        runFont.style === font.style &&
        runFont.size * runScale === font.size;
      if (sameAsBase) continue;
      const key = `${colorKey(runColor ?? {})}|${runFont.family}|${runFont.style}|${runFont.size}`;
      let styleId = seen.get(key);
      if (styleId === undefined) {
        styleId = table.length + 1;
        seen.set(key, styleId);
        table.push({
          styleID: styleId,
          ...(runColor ? { fillPaints: [solidPaint(runColor, runRef)] } : {}),
          fontName: {
            family: runFont.family,
            style: runFont.style,
            postscript: "",
          },
          fontSize: runFont.size * runScale,
        });
      }
      for (let i = start; i < end; i++) ids[i] = styleId;
    }
    if (table.length) {
      textData.characterStyleIDs = ids;
      textData.styleOverrideTable = table;
    }
  }
  fields.textData = textData;
}

const TEXT_FIELD_NAMES = [
  "fontName",
  "fontSize",
  "lineHeight",
  "letterSpacing",
  "textAlignHorizontal",
  "textAlignVertical",
  "textAutoResize",
  "textCase",
  "textDecoration",
  "autoRename",
  "fontVariantCommonLigatures",
  "fontVariantContextualLigatures",
  "fontVersion",
  "textUserLayoutVersion",
  "textExplicitLayoutVersion",
  "textBidiVersion",
  "textTracking",
  "emojiImageSet",
  "paragraphSpacing",
  "paragraphIndent",
  "textData",
];

// Controle nativo range: o navegador desenha trilho/thumb sem CSS
// capturável — sem desenho próprio o slider virava barra vazia com
// o valor como texto. Trilho + preenchimento + thumb pela fração
// (value-min)/(max-min), cor do accent-color capturado.
function emitRangeParts(
  ctx: EmitContext,
  node: CaptureNode,
  parent: FigGuidParts,
  size: Size,
): void {
  if (
    node.tag !== "input" ||
    (node.attributes?.type ?? "").toLowerCase() !== "range" ||
    size.width <= 0 ||
    size.height <= 0
  )
    return;
  const min = Number(node.attributes?.min ?? 0);
  const max = Number(node.attributes?.max ?? 100);
  const value = Number(node.attributes?.value ?? node.text ?? min);
  const fraction =
    max > min ? Math.max(0, Math.min(1, (value - min) / (max - min))) : 0;
  const accent =
    styleColor(ctx, node.styles["accent-color"]) ??
    ({ r: 0.15, g: 0.39, b: 0.92, a: 1 } as Rgba);
  const trackY = Math.max(0, (size.height - 4) / 2);
  const thumb = Math.min(16, size.height, size.width);
  const parts: {
    name: string;
    type: string;
    x: number;
    y: number;
    width: number;
    height: number;
    color: Rgba;
  }[] = [
    {
      name: "range-track",
      type: "ROUNDED_RECTANGLE",
      x: 0,
      y: trackY,
      width: size.width,
      height: 4,
      color: { r: 0.5, g: 0.5, b: 0.55, a: 0.45 },
    },
    {
      name: "range-fill",
      type: "ROUNDED_RECTANGLE",
      x: 0,
      y: trackY,
      width: Math.max(4, fraction * size.width),
      height: 4,
      color: accent,
    },
    {
      name: "range-thumb",
      type: "ROUNDED_RECTANGLE",
      x: fraction * Math.max(0, size.width - thumb),
      y: Math.max(0, (size.height - thumb) / 2),
      width: thumb,
      height: thumb,
      color: accent,
    },
  ];
  parts.forEach((part, index) => {
    const fields = commonFields(
      ctx,
      parent,
      index,
      part.type,
      part.name,
      { width: part.width, height: part.height },
      part.x,
      part.y,
      !node.hidden,
    );
    fields.stackPositioning = "ABSOLUTE";
    fields.fillPaints = [solidPaint(part.color)];
    fields.cornerRadius = part.name === "range-thumb" ? part.width / 2 : 2;
    ctx.nodes.push(fields);
  });
}

// Grade de pontinhos como filho VECTOR sintético atrás dos filhos
// reais (índice 0; quem chama desloca os irmãos): um círculo por
// ponto da grade, cor/raio do gradiente, passo do background-size.
function emitBackgroundPattern(
  ctx: EmitContext,
  node: CaptureNode,
  parent: FigGuidParts,
  size: Size,
  pattern: BackgroundPattern,
): void {
  const centers = patternDotCenters(pattern, size);
  if (!centers.length) return;
  const fields = commonFields(
    ctx,
    parent,
    0,
    "VECTOR",
    "background-pattern",
    size,
    0,
    0,
    !node.hidden,
  );
  // Cor literal capturada, sem colorVar: o sintético não carrega
  // âncora de mode própria e a cor já é a do tema da tela. Com
  // mask-image linear (fade do hero) o fill vira GRADIENT_LINEAR:
  // mesma cor do ponto, alfa multiplicado pelo alfa da mascara
  // em cada parada — sem isso os pontos descem com forca
  // constante onde o site ja apagou a grade.
  fields.stackPositioning = "ABSOLUTE";
  fields.fillPaints = pattern.maskFade
    ? [
        {
          type: "GRADIENT_LINEAR",
          opacity: 1,
          visible: true,
          blendMode: "NORMAL",
          stops: pattern.maskFade.stops.map((stop) => ({
            color: {
              ...pattern.color,
              a: pattern.color.a * stop.alpha,
            },
            position: stop.position,
          })),
          stopsVar: pattern.maskFade.stops.map((stop) => {
            const color = {
              ...pattern.color,
              a: pattern.color.a * stop.alpha,
            };
            const ref = alphaVariableForPaint(ctx, color);
            return {
              color,
              ...(ref ? { colorVar: variableBinding(ref) } : {}),
              position: stop.position,
            };
          }),
          transform: linearGradientTransform(pattern.maskFade.angle),
        },
      ]
    : [
        solidPaint(
          pattern.color,
          pattern.color.a < 1
            ? alphaVariableForPaint(ctx, { ...pattern.color, a: 1 })
            : variableForPaint(ctx, undefined, pattern.color, "svg"),
        ),
      ];
  fields.strokePaints = [];
  const dotCommands = centers.flatMap((center) =>
    ellipseCommands(center.x, center.y, pattern.dotRadius, pattern.dotRadius),
  );
  fields.fillGeometry = [
    {
      windingRule: "NONZERO",
      commandsBlob: registerBlob(ctx, commandsBlob(dotCommands, 1)),
      styleID: 0,
    },
  ];
  attachVectorData(ctx, fields, dotCommands, "NONZERO");
  ctx.nodes.push(fields);
}

// Borda não-uniforme como faixa VECTOR sintética por lado
// (border-top/right/bottom/left) encostada na borda da caixa:
// o schema emitido não tem strokeWeight por lado, e o stroke do
// frame pintava os 4 lados (ou nenhum, lendo o 1º token da lista
// computada). Topo/baixo ocupam a largura inteira; esquerda/
// direita descontam topo/baixo pra canto não pintar duas vezes.
// Dashed/dotted segmenta a faixa na mesma proporção do
// dashPatternOf (3w/2w, ponto w/2w); double/groove/ridge/inset/
// outset saem sólidos (limitação em docs/FIG.md).
function emitBorderSides(
  ctx: EmitContext,
  node: CaptureNode,
  parent: FigGuidParts,
  size: Size,
  sides: ResolvedBorderSide[],
  startIndex: number,
): void {
  const widthOf = (side: Side): number =>
    sides.find((entry) => entry.side === side)?.width ?? 0;
  sides.forEach((side, offset) => {
    const horizontal = side.side === "top" || side.side === "bottom";
    const length = horizontal
      ? size.width
      : Math.max(0, size.height - widthOf("top") - widthOf("bottom"));
    if (length <= 0) return;
    const stripWidth = horizontal ? length : side.width;
    const stripHeight = horizontal ? side.width : length;
    const x = side.side === "right" ? size.width - side.width : 0;
    const y =
      side.side === "bottom"
        ? size.height - side.width
        : side.side === "top"
          ? 0
          : widthOf("top");
    const fields = commonFields(
      ctx,
      parent,
      startIndex + offset,
      "VECTOR",
      `border-${side.side}`,
      { width: stripWidth, height: stripHeight },
      x,
      y,
      !node.hidden,
    );
    fields.stackPositioning = "ABSOLUTE";
    fields.fillPaints = [solidPaint(side.color, side.ref)];
    fields.strokePaints = [];
    // Segmentos do tracejado ao longo da faixa.
    const dash =
      side.style === "dashed"
        ? { on: side.width * 3, off: side.width * 2 }
        : side.style === "dotted"
          ? { on: side.width, off: side.width * 2 }
          : null;
    const segments: { start: number; length: number }[] = [];
    if (dash) {
      for (let at = 0; at < length; at += dash.on + dash.off)
        segments.push({ start: at, length: Math.min(dash.on, length - at) });
    } else segments.push({ start: 0, length });
    const stripCommands = segments.flatMap((segment) =>
      roundedRectCommands(
        horizontal ? segment.start : 0,
        horizontal ? 0 : segment.start,
        horizontal ? segment.length : side.width,
        horizontal ? side.width : segment.length,
        side.style === "dotted" ? side.width / 2 : 0,
      ),
    );
    fields.fillGeometry = [
      {
        windingRule: "NONZERO",
        commandsBlob: registerBlob(ctx, commandsBlob(stripCommands, 1)),
        styleID: 0,
      },
    ];
    attachVectorData(ctx, fields, stripCommands, "NONZERO");
    ctx.nodes.push(fields);
  });
}

function emitNode(
  ctx: EmitContext,
  node: CaptureNode,
  parent: FigGuidParts,
  index: number,
  x: number,
  y: number,
  box: Box,
  expand: boolean,
  parentFlex?: "row" | "column",
  childLayout?: ChildLayout,
): Size {
  const instanceSize = emitInstance(
    ctx,
    node,
    parent,
    index,
    x,
    y,
    box,
    expand,
    parentFlex,
    childLayout,
  );
  if (instanceSize) return instanceSize;

  const size = { width: box.width, height: box.height };
  const runs = collectTextRuns(node);
  const isText = isTextLeaf(node) || runs !== null;
  const metrics = textMetrics(node, size, isText, runs);
  // Forma SVG com geometria real é VECTOR: como FRAME o paint de
  // stroke virava borda do frame e o glifo sumia (quadrados vazios
  // no Figma real: logo, tema, setas).
  const svgGeometry = SVG_SHAPE_TAGS.has(node.tag)
    ? svgShapeCommands(node)
    : null;
  const fields = commonFields(
    ctx,
    parent,
    index,
    isText ? "TEXT" : svgGeometry ? "VECTOR" : "FRAME",
    nodeName(node),
    size,
    x,
    y,
    !node.hidden,
  );
  // Tag tipada da captura viaja com o no fig (interno, nao
  // serializa): overlay nativo (datalist) se reconhece pela
  // tag, nao por regex sobre o nome seletor — datalist sem
  // id/classe escapava do padrao e desenhava (Akane).
  fields.sourceTag = node.tag;
  const nodeScroll = scrollBehaviorOf(node);
  if (nodeScroll) fields.scrollBehavior = nodeScroll;
  if (ctx.collectingNodes && ctx.currentPath)
    ctx.collectingNodes.push({
      guid: fields.guid as FigGuidParts,
      path: ctx.currentPath,
      hidden: !!node.hidden,
    });
  const opacity = Number(node.styles.opacity);
  if (Number.isFinite(opacity)) fields.opacity = opacity;
  const effects = figEffectsOf(node.styles);
  if (effects.length) fields.effects = effects;
  applyCssTransform(fields, node, size, x, y);

  const paints = resolvePaints(ctx, node, size, fields);
  // Bitmap capturado (img, gráfico/grafo reconhecido) pinta a caixa
  // mesmo quando o nó carrega texto extraído do papel — senão o div
  // do gráfico nascia só com a cor do texto.
  if (paints.image) {
    fields.fillPaints = [paints.image];
  } else if (isText) {
    // background-clip:text: o gradiente capturado pinta o glifo,
    // nao a caixa; cor solida transparente nao pode vence-lo.
    const clipText = /text/.test(
      `${node.styles["background-clip"] ?? ""} ${node.styles["-webkit-background-clip"] ?? ""}`,
    );
    fields.fillPaints =
      clipText && paints.gradient
        ? [paints.gradient]
        : paints.currentColor
          ? [solidPaint(paints.currentColor, paints.currentRef)]
          : [];
  } else if (paints.gradient) {
    // Fundo solido embaixo dos gradientes (bottom->top).
    fields.fillPaints = [
      ...(paints.background
        ? [solidPaint(paints.background, paints.backgroundRef)]
        : []),
      ...paints.gradients,
    ];
  } else {
    const paint = paints.svgFill ?? paints.background;
    fields.fillPaints = paint
      ? [
          solidPaint(
            paint,
            paints.svgFill ? paints.svgFillRef : paints.backgroundRef,
          ),
        ]
      : [];
  }
  if (paints.borderColor && paints.borderWidth > 0) {
    fields.strokePaints = [solidPaint(paints.borderColor, paints.borderRef)];
    fields.strokeWeight = paints.borderWidth;
    fields.bordersTakeSpace = true;
    // Border dashed/dotted: dashPattern no stroke do frame. SVG
    // tracejado é reescrito escalado em emitSvgGeometry.
    const dash = dashPatternOf(node.styles, paints.borderWidth);
    if (dash && !svgGeometry) {
      fields.dashPattern = dash;
      if (node.styles["border-style"]?.trim().toLowerCase() === "dotted")
        fields.strokeCap = "ROUND";
    }
  } else {
    fields.strokePaints = [];
  }

  const radius = cornerRadiiOf(node.styles, size);
  if (radius.some((corner) => corner > 0)) {
    // cornerRadius é o valor uniforme; canto diferente mora nos
    // rectangle*CornerRadius (aba só em cima, blockquote à direita).
    fields.cornerRadius = radius[0];
    fields.rectangleTopLeftCornerRadius = radius[0];
    fields.rectangleTopRightCornerRadius = radius[1];
    fields.rectangleBottomRightCornerRadius = radius[2];
    fields.rectangleBottomLeftCornerRadius = radius[3];
  }

  if (!isText) {
    // Overflow hidden/clip/auto recorta no Figma igual ao navegador
    // (carrossel não vaza, card não transborda); visible não recorta.
    const overflow = `${node.styles.overflow ?? ""} ${node.styles["overflow-x"] ?? ""} ${node.styles["overflow-y"] ?? ""}`;
    if (!svgGeometry)
      fields.frameMaskDisabled = !/hidden|clip|auto|scroll/.test(overflow);
    if (svgGeometry) {
      emitSvgGeometry(ctx, node, fields, size, svgGeometry, paints);
    } else {
      fields.fillGeometry = [
        {
          windingRule: "NONZERO",
          commandsBlob: registerBlob(
            ctx,
            rectangleBlob(size.width, size.height, radius),
          ),
          styleID: 0,
        },
      ];
    }
  } else {
    emitTextFields(ctx, node, fields, runs, metrics, paints);
  }

  // Texto com fundo próprio (botão primário, aba selecionada): o nó
  // TEXT só carrega a cor do texto e o fundo sumia. Vira FRAME com
  // fundo/borda/raio do elemento e o TEXT como filho inset pelo
  // padding. Mesmo wrapper quando a caixa tem padding ou centragem
  // flex sem paint: link de navegação é TEXT cuja caixa inclui
  // padding e cujo glifo é centrado por flex, então o Figma o
  // desenhava no canto da caixa e o menu saía desalinhado.
  const plan = !isText && !svgGeometry ? autoLayoutPlan(node, size, box) : null;
  if (plan) Object.assign(fields, plan.fields);
  const wrapped = wrapTextNode(
    ctx,
    node,
    fields,
    size,
    isText,
    runs,
    metrics,
    paints,
    radius,
    parentFlex,
    childLayout,
  );
  if (wrapped) return size;

  applyFlexChild(fields, node, parentFlex, childLayout);
  ctx.nodes.push(fields);
  const ownGuid = fields.guid as FigGuidParts;
  emitRangeParts(ctx, node, ownGuid, size);
  // Sintéticos atrás dos filhos reais: grade de pontinhos no
  // índice 0, faixas de borda em seguida; deslocam a ordem de
  // pintura dos irmãos.
  const patternOffset = paints.pattern && !isText ? 1 : 0;
  if (patternOffset && paints.pattern)
    emitBackgroundPattern(ctx, node, ownGuid, size, paints.pattern);
  const borderOffset = isText ? 0 : paints.borderSides.length;
  if (borderOffset)
    emitBorderSides(
      ctx,
      node,
      ownGuid,
      size,
      paints.borderSides,
      patternOffset,
    );
  const syntheticOffset = patternOffset + borderOffset;

  if (!isText) {
    const previousSvgScale = ctx.currentSvgScale;
    if (node.tag === "svg") ctx.currentSvgScale = svgScale(ctx, node, size);
    const parentPath = ctx.currentPath;
    // Ordem de pintura segue z-index, não a ordem do DOM: anéis e
    // monograma decorativos têm z-index -1 e pintavam sobre o card
    // quando emitidos por último. parentIndex.position é a ordem
    // de pintura no Figma; a emissão continua na ordem do DOM.
    const paintIndex = new Map<number, number>();
    // Com Auto Layout a ordem das camadas dos filhos em fluxo e
    // a ordem do DOM (e a ordem do fluxo); absoluto fora do
    // fluxo pinta atras com z negativo e na frente sem ele.
    box.children
      .map((child, childIndex) => ({
        childIndex,
        z: plan
          ? plan.childLayout.get(child)?.absolute
            ? paintOrderKey(child.node) < 0
              ? -1
              : 1
            : 0
          : paintOrderKey(child.node),
      }))
      .sort((a, b) => a.z - b.z || a.childIndex - b.childIndex)
      .forEach((entry, order) => {
        paintIndex.set(entry.childIndex, order + syntheticOffset);
      });
    box.children.forEach((child, childIndex) => {
      ctx.currentPath = parentPath
        ? `${parentPath}/${child.node.tag}.${child.node.classes[0] ?? ""}[${childIndex}]`
        : undefined;
      const layout = plan?.childLayout.get(child);
      const margin = layout?.extraPrimary ?? 0;
      if (
        plan &&
        (margin > AUTO_LAYOUT_TOLERANCE || layout?.extraCounter) &&
        !layout?.grow
      ) {
        // Wrapper margin transparente em fluxo: padding primario
        // e a margem excedente, filho na posicao exata dentro.
        const row = plan.direction === "row";
        const lineStart = layout?.lineCounterStart ?? plan.counterStart;
        const lineSize = layout?.lineCounterSize ?? plan.counterSize;
        const counterOffset =
          layout?.extraCounter ?? (row ? child.y : child.x) - lineStart;
        const wrapper = commonFields(
          ctx,
          ownGuid,
          paintIndex.get(childIndex) ?? childIndex,
          "FRAME",
          "margin",
          {
            width: row ? child.box.width + margin : lineSize,
            height: row ? lineSize : child.box.height + margin,
          },
          row ? child.x - margin : lineStart,
          row ? lineStart : child.y - margin,
          !child.node.hidden,
        );
        Object.assign(wrapper, {
          fillPaints: [],
          strokePaints: [],
          frameMaskDisabled: true,
          stackMode: row ? "HORIZONTAL" : "VERTICAL",
          stackWrap: "NO_WRAP",
          stackSpacing: 0,
          stackHorizontalPadding: row ? margin : counterOffset,
          stackVerticalPadding: row ? counterOffset : margin,
          stackPaddingRight: 0,
          stackPaddingBottom: 0,
          stackPrimarySizing: "RESIZE_TO_FIT",
          stackCounterSizing: "FIXED",
          stackPrimaryAlignItems: "MIN",
          stackCounterAlignItems: "MIN",
          stackCounterAlignContent: "AUTO",
          stackLayoutVersion: 1,
        });
        ctx.nodes.push(wrapper);
        emitNode(
          ctx,
          child.node,
          wrapper.guid as FigGuidParts,
          0,
          row ? margin : counterOffset,
          row ? counterOffset : margin,
          child.box,
          false,
          plan.direction,
          layout?.alignSelf ? { alignSelf: layout.alignSelf } : undefined,
        );
        return;
      }
      emitNode(
        ctx,
        child.node,
        ownGuid,
        paintIndex.get(childIndex) ?? childIndex,
        child.x,
        child.y,
        child.box,
        false,
        plan?.direction,
        layout,
      );
    });
    ctx.currentPath = parentPath;
    if (previousSvgScale === undefined) delete ctx.currentSvgScale;
    else ctx.currentSvgScale = previousSvgScale;
  }
  return size;
}

function emitSvgGeometry(
  ctx: EmitContext,
  node: CaptureNode,
  fields: FigNodeChange,
  size: Size,
  geometry: PathCommand[],
  paints: ResolvedPaints,
): void {
  // Geometria vive em coordenadas do viewBox; a caixa do nó é o
  // bbox capturado (stroke incluído). Escala e centra a linha
  // central na caixa em vez de largar coordenadas cruas na origem.
  const baseScale = svgScale(ctx, node, size);
  const bounds = commandsBounds(geometry);
  // A caixa capturada do path é o bbox da geometria, sem o stroke:
  // contorno expandido vazava meia largura pra cada lado e o
  // Figma cortava (logo "B" sem a borda esquerda). Encolhe a
  // geometria pra geometria+stroke caberem na caixa.
  const strokePx = paints.borderColor ? paints.borderWidth : 0;
  const fit =
    bounds && strokePx > 0
      ? Math.min(
          1,
          Math.max(
            0.1,
            (size.width - strokePx) / (bounds.width * baseScale || 1),
          ),
          Math.max(
            0.1,
            (size.height - strokePx) / (bounds.height * baseScale || 1),
          ),
        )
      : 1;
  const scale = baseScale * fit;
  const dx = bounds
    ? (size.width - bounds.width * scale) / 2 - bounds.minX * scale
    : 0;
  const dy = bounds
    ? (size.height - bounds.height * scale) / 2 - bounds.minY * scale
    : 0;
  const local = transformCommands(geometry, scale, dx, dy);
  const windingRule =
    node.attributes?.["fill-rule"] === "evenodd" ? "ODD" : "NONZERO";
  fields.fillGeometry =
    paints.svgFill || paints.background
      ? [
          {
            windingRule,
            commandsBlob: registerBlob(ctx, commandsBlob(local, 1)),
            styleID: 0,
          },
        ]
      : [];
  if (!paints.borderColor || paints.borderWidth <= 0) {
    attachVectorData(ctx, fields, local, windingRule);
    return;
  }
  const lineCap =
    node.styles["stroke-linecap"] ??
    node.attributes?.["stroke-linecap"] ??
    "round";
  const lineJoin =
    node.styles["stroke-linejoin"] ??
    node.attributes?.["stroke-linejoin"] ??
    "round";
  // Tracejado: dashPattern escalado pro nó e linha central
  // recortada antes de expandir — stroke-only perde o stroke
  // logo abaixo, então só o campo não tracejaria no Figma.
  const dash = dashPatternOf(node.styles, 0);
  const scaledDash = dash?.map((value) => value * scale) ?? null;
  if (scaledDash) fields.dashPattern = scaledDash;
  const centerline = scaledDash
    ? dashedCenterline(local, scaledDash, dashOffsetOf(node.styles) * scale)
    : local;
  const outlineCommands = strokeOutlineCommands(
    centerline,
    paints.borderWidth,
    lineCap,
    lineJoin,
  );
  const outlineBlob = registerBlob(ctx, commandsBlob(outlineCommands, 1));
  if (!paints.svgFill && !paints.background) {
    // Ícone só de stroke (lucide sol/lua, logo, chevron): o contorno
    // expandido em strokeGeometry com paint de stroke renderizava
    // quadrado vazio — o Figma preenche fillGeometry, não traça o
    // blob de contorno. O contorno vai como fillGeometry pintado
    // com a cor do stroke e sem stroke nenhum.
    fields.fillGeometry = [
      { windingRule: "NONZERO", commandsBlob: outlineBlob, styleID: 0 },
    ];
    fields.fillPaints = [solidPaint(paints.borderColor, paints.borderRef)];
    fields.strokePaints = [];
    fields.strokeWeight = 0;
    delete fields.bordersTakeSpace;
    attachVectorData(ctx, fields, outlineCommands, "NONZERO");
  } else {
    fields.strokeGeometry = [
      { windingRule: "NONZERO", commandsBlob: outlineBlob, styleID: 0 },
    ];
    fields.strokeJoin =
      lineJoin === "miter" ? "MITER" : lineJoin === "bevel" ? "BEVEL" : "ROUND";
    fields.strokeCap =
      lineCap === "square" ? "SQUARE" : lineCap === "butt" ? "NONE" : "ROUND";
    attachVectorData(ctx, fields, local, windingRule);
  }
}

// Devolve true quando o texto ganhou wrapper FRAME (já empurrado
// junto do TEXT); false quando o nó segue o fluxo normal.
function wrapTextNode(
  ctx: EmitContext,
  node: CaptureNode,
  fields: FigNodeChange,
  size: Size,
  isText: boolean,
  runs: TextRun[] | null,
  metrics: TextMetrics,
  paints: ResolvedPaints,
  radius: CornerRadii,
  parentFlex: "row" | "column" | undefined,
  childLayout?: ChildLayout,
): boolean {
  const padLeft = paddingSide(node, "left", size.width);
  const padTop = paddingSide(node, "top", size.width);
  const padRight = paddingSide(node, "right", size.width);
  const padBottom = paddingSide(node, "bottom", size.width);
  const flexRow =
    /^(inline-)?flex$/.test(node.styles.display ?? "") &&
    node.styles["flex-direction"] !== "column" &&
    node.styles["flex-direction"] !== "column-reverse";
  const flexColumn =
    /^(inline-)?flex$/.test(node.styles.display ?? "") && !flexRow;
  // Grid place-items:center (botão de seta do carrossel): o glifo
  // sentava no canto da caixa sobre a borda do card.
  const gridCenter =
    /^(inline-)?grid$/.test(node.styles.display ?? "") &&
    (node.styles["place-items"]?.includes("center") ||
      (node.styles["align-items"] === "center" &&
        (node.styles["justify-items"] === "center" ||
          node.styles["justify-content"] === "center")));
  const verticalCenter =
    (flexRow && node.styles["align-items"] === "center") ||
    (flexColumn && node.styles["justify-content"] === "center") ||
    gridCenter;
  const horizontalCenter =
    (flexRow && node.styles["justify-content"] === "center") ||
    (flexColumn && node.styles["align-items"] === "center") ||
    gridCenter;
  const textInset =
    isText &&
    !runs &&
    (padLeft + padRight + padTop + padBottom > 0 ||
      verticalCenter ||
      horizontalCenter);
  if (
    !isText ||
    !(
      paints.background ||
      paints.gradient ||
      paints.pattern ||
      paints.borderSides.length ||
      textInset
    )
  )
    return false;

  const backgroundFields: FigNodeChange = {
    ...fields,
    guid: guidOf(1, ctx.nextLocal++),
    type: "FRAME",
    fillPaints: paints.gradient
      ? [
          ...paints.gradients,
          ...(paints.background
            ? [solidPaint(paints.background, paints.backgroundRef)]
            : []),
        ]
      : paints.background
        ? [solidPaint(paints.background, paints.backgroundRef)]
        : [],
    frameMaskDisabled: true,
    fillGeometry: [
      {
        windingRule: "NONZERO",
        commandsBlob: registerBlob(
          ctx,
          rectangleBlob(size.width, size.height, radius),
        ),
        styleID: 0,
      },
    ],
  };
  for (const fieldName of TEXT_FIELD_NAMES) delete backgroundFields[fieldName];
  const rawLineHeight = px(node.styles["line-height"], {
    fontSize: metrics.fontPx,
  });
  const lineHeightPx =
    rawLineHeight !== null && rawLineHeight > 0
      ? rawLineHeight < 4
        ? rawLineHeight * metrics.fontPx
        : rawLineHeight
      : metrics.fontPx * 1.4;
  const contentWidth = Math.max(1, size.width - padLeft - padRight);
  const contentHeight = Math.max(1, size.height - padTop - padBottom);
  // Crescimento WIDTH_AND_HEIGHT é pra direita a partir do x:
  // texto centrado/à direita cuja métrica no Figma passa da caixa
  // de conteúdo desloca o x pela folga, senão atravessa o padding
  // e a borda da pílula (badge cortado na prova mobile).
  const align = node.styles["text-align"];
  const textX =
    align === "right" || align === "end"
      ? Math.max(2, size.width - padRight - metrics.glyphWidth)
      : horizontalCenter && align !== "center"
        ? Math.max(2, padLeft + (contentWidth - metrics.glyphWidth) / 2)
        : padLeft;
  const textY =
    padTop +
    (verticalCenter &&
    (metrics.singleLine ||
      contentHeight <= lineHeightPx * 2.4 ||
      metrics.glyphWidth * metrics.fontScale <= contentWidth * 1.2)
      ? Math.max(0, (contentHeight - lineHeightPx) / 2)
      : 0);
  fields.parentIndex = {
    guid: backgroundFields.guid as FigGuidParts,
    // Grade de pontinhos e faixas de borda ocupam os primeiros
    // índices do wrapper, texto depois.
    position: siblingPosition(
      (paints.pattern ? 1 : 0) + paints.borderSides.length,
    ),
  };
  fields.transform = {
    m00: 1,
    m01: 0,
    m02: textX,
    m10: 0,
    m11: 1,
    m12: textY,
  };
  fields.size = {
    x: clampFinite(
      Math.max(
        1,
        size.width - padLeft - padRight,
        metrics.singleLine ? metrics.glyphWidth * metrics.fontScale + 6 : 1,
      ),
      1,
    ),
    y: clampFinite(Math.max(1, size.height - padTop - padBottom), 1),
  };
  // O inset encolhe a caixa do texto pelo padding: rótulo de uma
  // linha que cabia na caixa cheia quebra na caixa de conteúdo sob
  // a métrica do Figma. Auto-width dimensiona pelo glifo.
  if (
    metrics.singleLine ||
    contentHeight <= lineHeightPx * 1.6 ||
    ((verticalCenter || horizontalCenter) &&
      (contentHeight <= lineHeightPx * 2.4 ||
        metrics.glyphWidth * metrics.fontScale <= contentWidth * 1.2))
  )
    fields.textAutoResize = "WIDTH_AND_HEIGHT";
  fields.strokePaints = [];
  // Wrapper de texto (botao/link) tambem e Auto Layout: padding
  // do elemento e centragem flex/grid viram stack configurado,
  // texto como filho em fluxo. Hug no eixo em que padding +
  // glifo/linha reproduzem a caixa capturada (botao abraça o
  // rotulo); caixa fixa maior que o texto segue FIXED.
  const hugWidth =
    metrics.singleLine &&
    Math.abs(
      size.width -
        (padLeft + padRight + metrics.glyphWidth * metrics.fontScale),
    ) <= 10;
  const hugHeight =
    metrics.singleLine &&
    Math.abs(size.height - (padTop + padBottom + lineHeightPx)) <= 4;
  Object.assign(backgroundFields, {
    stackMode: flexColumn ? "VERTICAL" : "HORIZONTAL",
    stackWrap: "NO_WRAP",
    stackSpacing: 0,
    stackHorizontalPadding: padLeft,
    stackVerticalPadding: padTop,
    stackPaddingRight: padRight,
    stackPaddingBottom: padBottom,
    stackPrimarySizing: (flexColumn ? hugHeight : hugWidth)
      ? "RESIZE_TO_FIT"
      : "FIXED",
    stackCounterSizing: (flexColumn ? hugWidth : hugHeight)
      ? "RESIZE_TO_FIT"
      : "FIXED",
    stackPrimaryAlignItems: flexColumn
      ? verticalCenter
        ? "CENTER"
        : "MIN"
      : horizontalCenter
        ? "CENTER"
        : align === "right" || align === "end"
          ? "MAX"
          : "MIN",
    stackCounterAlignItems: flexColumn
      ? horizontalCenter
        ? "CENTER"
        : "MIN"
      : verticalCenter
        ? "CENTER"
        : "MIN",
    stackCounterAlignContent: "AUTO",
    stackLayoutVersion: 1,
  });
  applyFlexChild(backgroundFields, node, parentFlex, childLayout);
  ctx.nodes.push(backgroundFields);
  if (paints.pattern)
    emitBackgroundPattern(
      ctx,
      node,
      backgroundFields.guid as FigGuidParts,
      size,
      paints.pattern,
    );
  if (paints.borderSides.length)
    emitBorderSides(
      ctx,
      node,
      backgroundFields.guid as FigGuidParts,
      size,
      paints.borderSides,
      paints.pattern ? 1 : 0,
    );
  ctx.nodes.push(fields);
  return true;
}

// ---------------------------------------------------------------------
// Bundle -> mensagem NODE_CHANGES
// ---------------------------------------------------------------------

function rootFields(name: string, type: string): FigNodeChange {
  return {
    guid: guidOf(0, 0),
    phase: "CREATED",
    type,
    name,
    visible: true,
    opacity: 1,
    transform: translationMatrix(0, 0),
    strokeWeight: 0,
    strokeAlign: "CENTER",
    strokeJoin: "BEVEL",
  };
}

// Só a raiz desoculta (definição do componente). Filho oculto no
// modelo (menu fechado, painel inativo, clone do carrossel) nasce
// oculto no símbolo; instância liga via override visible. Só o
// retângulo 0×0 do oculto sai: largura 0 com altura real é
// geometria legítima (path vertical, divisor em pé).
function unhideModel(
  node: CaptureNode,
  isRoot = true,
  insideClone = false,
): CaptureNode {
  // Clone declarado (carrossel triplicado) é oculto por semântica,
  // não só quando a captura marcou: sem impor aqui, a cópia do
  // scroll inicial ainda não assentado nascia visível duplicando
  // o card no frame. Descendente de clone também nasce oculto.
  const declaredClone =
    insideClone || node.attributes?.["data-briefingjs-clone"] !== undefined;
  const clone: CaptureNode = {
    ...node,
    ...(declaredClone && !isRoot ? { hidden: true } : {}),
    children: node.children.map((child) =>
      unhideModel(child, false, declaredClone),
    ),
  };
  if (isRoot) delete clone.hidden;
  if (clone.rect && clone.rect.width === 0 && clone.rect.height === 0)
    delete clone.rect;
  return clone;
}

// Geometria real do filho oculto no símbolo: menu fechado no modelo
// tem rect 0×0 e display:none, então medir como capturado colapsava
// a caixa (180×14, itens empilhados em 7,7) e a instância que liga
// o override visible mostrava o menu quebrado sobre o hero. Desoculta
// só pra medir/emitir a geometria; quem chama restaura visible=false
// nos nós originalmente ocultos e o override continua mandando.
function revealModelGeometry(node: CaptureNode): CaptureNode {
  const declaredClone =
    node.attributes?.["data-briefingjs-clone"] !== undefined;
  const styles = { ...node.styles };
  if (!declaredClone && styles.display === "none") delete styles.display;
  const clone: CaptureNode = {
    ...node,
    styles,
    children: node.children.map(revealModelGeometry),
  };
  if (!declaredClone) delete clone.hidden;
  if (clone.rect && clone.rect.width === 0 && clone.rect.height === 0)
    delete clone.rect;
  return clone;
}

// Visibilidade dentro do símbolo: a da captura com a raiz
// forçada visível, porque o símbolo é a definição do componente.
// Modelo oculto como um todo (dialog fechado na tela base) tinha
// hidden propagado pros filhos pela captura, e restaurar o
// original esvaziava o ContactDialog no canvas (360×299 sem
// conteúdo, print do Bruno 2026-12-29). Abaixo da raiz, só nasce
// oculto quem tem motivo próprio (display:none, visibility,
// clone declarado, dialog/template fechado, input hidden, fora
// do documento) ou descende de quem tem — menu fechado dentro de
// componente visível segue oculto e a instância liga via override.
function ownHiddenReason(
  node: CaptureNode,
  parent: CaptureNode | null,
): boolean {
  if (
    parent?.tag === "details" &&
    parent.attributes?.open === undefined &&
    node.tag !== "summary"
  )
    return true;
  if (node.styles.display === "none") return true;
  if (
    node.styles.visibility === "hidden" ||
    node.styles.visibility === "collapse"
  )
    return true;
  if (node.attributes?.["data-briefingjs-clone"] !== undefined) return true;
  if (node.tag === "template") return true;
  if (node.tag === "dialog" && node.attributes?.open === undefined) return true;
  if (node.tag === "input" && node.attributes?.type === "hidden") return true;
  if (
    node.rect &&
    node.rect.width > 0 &&
    node.rect.height > 0 &&
    (node.rect.x + node.rect.width <= 0 || node.rect.y + node.rect.height <= 0)
  )
    return true;
  return false;
}

function symbolHiddenPaths(
  node: CaptureNode,
  path: string,
  ancestorHidden: boolean,
  out: Map<string, boolean>,
): void {
  out.set(path, ancestorHidden);
  if (collectTextRuns(node)) return;
  effectiveChildren(node).forEach((child, index) => {
    symbolHiddenPaths(
      child,
      `${path}/${child.tag}.${child.classes[0] ?? ""}[${index}]`,
      ancestorHidden || ownHiddenReason(child, node),
      out,
    );
  });
}

// Só variável de projeto vira variável do .fig: biblioteca separada
// na captura (bibliotecaVars) e namespace de biblioteca ficam fora.
function themeVariableNames(bundle: CaptureBundle): string[] {
  return [
    ...new Set([
      ...Object.keys(bundle.theme.light),
      ...Object.keys(bundle.theme.dark),
    ]),
  ]
    .filter(
      (name) =>
        !bundle.theme.libraryVars?.includes(name) &&
        !/^--(tw|vscode|monaco|radix)-/.test(name),
    )
    .sort();
}

function defaultTheme(bundle: CaptureBundle): ThemeName {
  return bundle.theme.defaultMode === "light" ? "light" : "dark";
}

function modeMapFor(collectionLocal: number, theme: ThemeName): FigNodeChange {
  return {
    entries: [
      {
        variableSetID: { guid: guidOf(1, collectionLocal) },
        variableModeID: guidOf(2, theme === "light" ? 1 : 2),
      },
    ],
  };
}

// Contexto da última conversão: generateFig e mergeFigPages
// precisam dos bytes das imagens coletados na conversão.
let lastContext: EmitContext | null = null;

// Campo de filho de auto layout so existe dentro de pai em
// fluxo: stackPositioning/stackChild* sob pai sem stackMode e
// estado que o Figma nativo nunca emite (sintetico de
// borda/pattern/range nascia assim depois do auto layout em
// tudo, e o clique de aba/tema/EN morreu no Figma real em
// 2026-12-29). Posicao absoluta ja mora no transform; ignorar
// layout automatico so faz sentido com pai em fluxo.
export function stripOrphanStackFields(nodes: FigNodeChange[]): void {
  const keyOf = (guid: FigGuidParts): string =>
    `${guid.sessionID}:${guid.localID}`;
  const byGuid = new Map<string, FigNodeChange>();
  for (const node of nodes)
    if (node.guid) byGuid.set(keyOf(node.guid as FigGuidParts), node);
  for (const node of nodes) {
    const parent = node.parentIndex as { guid: FigGuidParts } | undefined;
    const parentNode = parent?.guid
      ? byGuid.get(keyOf(parent.guid))
      : undefined;
    if (parentNode?.stackMode) {
      // Oculto em fluxo empurra irmaos no relayout (issue #55):
      // fora do fluxo com posicao exata, como flutuante.
      if (node.visible === false) node.stackPositioning = "ABSOLUTE";
      continue;
    }
    delete node.stackPositioning;
    delete node.stackChildAlignSelf;
    delete node.stackChildPrimaryGrow;
  }
}

export function bundleToMessage(rawBundle: CaptureBundle): FigMessage {
  // Lib-specific frames (Monaco/xterm) before the generic path:
  // registry handlers rewrite collapsed lib nodes into faithful
  // editor/terminal frames with selectable text.
  const bundle: CaptureBundle = {
    ...rawBundle,
    screens: rawBundle.screens.map((screen) => ({
      ...screen,
      root: applyLibHandlers(screen.root),
    })),
    components: rawBundle.components.flatMap((component) => {
      if (!component.variantModels || component.variantModels.length < 2) {
        return [{ ...component, model: applyLibHandlers(component.model) }];
      }
      // Variante e simbolo proprio (issue #55): o plano agrupa os
      // simbolos Name/variant num component set; instancia da
      // pagina aponta pra variante inicial pelo id base.
      return component.variantModels.map((variant, variantIndex) => ({
        ...component,
        id: `${component.id}:${variant.name}`,
        name: `${component.name}/${variant.name}`,
        instanceName: component.name,
        initialVariant: variantIndex === 0,
        model: applyLibHandlers(variant.model),
      }));
    }),
  };
  const ctx: EmitContext = {
    nodes: [],
    blobs: [],
    blobIndex: new Map(),
    nextLocal: 1,
    symbols: new Map(),
    viewport: { width: 1440, height: 900 },
    images: new Map(),
    variables: new Map(),
    themeValues: { light: new Map(), dark: new Map() },
    themeTokens: [],
    currentTheme: defaultTheme(bundle),
    alphaVariables: new Map(),
    themeCollectionLocal: 0,
    internalGuid: null,
  };
  lastContext = ctx;

  // Variáveis pré-alocadas antes de qualquer paint: paint nasce
  // ligado (colorVar -> guid do VARIABLE) e o nó VARIABLE é emitido
  // depois com o mesmo guid.
  const variableNames = themeVariableNames(bundle);
  const collectionLocal = variableNames.length ? ctx.nextLocal++ : 0;
  ctx.themeCollectionLocal = collectionLocal;
  for (const name of variableNames)
    ctx.variables.set(name, { guid: guidOf(1, ctx.nextLocal++) });
  for (const theme of ["light", "dark"] as const) {
    const other: ThemeName = theme === "light" ? "dark" : "light";
    for (const name of variableNames) {
      const value = bundle.theme[theme][name] ?? bundle.theme[other][name];
      if (value) ctx.themeValues[theme].set(name, value);
    }
  }
  // Par claro/escuro de cada token pro casamento por papel: valor
  // ausente num mode herda o outro (token de mode único).
  for (const name of variableNames) {
    const ref = ctx.variables.get(name);
    if (!ref) continue;
    const modeKey = (theme: ThemeName): string | null => {
      const other: ThemeName = theme === "light" ? "dark" : "light";
      const value = bundle.theme[theme][name] ?? bundle.theme[other][name];
      const color = value ? parseCssColor(value) : null;
      return color ? colorKey(color) : null;
    };
    ctx.themeTokens.push({
      name,
      ref,
      light: modeKey("light"),
      dark: modeKey("dark"),
    });
  }

  const document = rootFields("Document", "DOCUMENT");
  document.documentColorProfile = "SRGB";
  ctx.nodes.push(document);

  const pageBackground = basicColor(
    bundle.theme.defaultMode === "light"
      ? bundle.theme.light["--page"]
      : bundle.theme.dark["--page"],
  ) ?? {
    r: 0.11764705926179886,
    g: 0.11764705926179886,
    b: 0.11764705926179886,
    a: 1,
  };
  const pageGuid = guidOf(0, 1);
  ctx.nodes.push({
    ...rootFields("Página 1", "CANVAS"),
    guid: pageGuid,
    parentIndex: { guid: guidOf(0, 0), position: "!" },
    // Fundo da pagina sempre #1d1d1d (Bruno, 2026-12-29).
    backgroundColor: PAGE_BACKGROUND_COLOR,
    backgroundOpacity: 1,
    backgroundEnabled: true,
  });

  // Layout das telas primeiro: a largura real das instâncias decide
  // a largura do símbolo.
  const screenBoxes = bundle.screens.map((screen) =>
    measureNode(
      screen.root,
      screen.size.width,
      { width: screen.size.width, height: screen.size.height },
      { fill: true },
    ),
  );
  const instanceWidths = new Map<string, number[]>();
  const collectInstanceWidths = (box: Box): void => {
    for (const child of box.children) {
      if (child.node.component) {
        const widths = instanceWidths.get(child.node.component) ?? [];
        widths.push(child.box.width);
        instanceWidths.set(child.node.component, widths);
      }
      collectInstanceWidths(child.box);
    }
  };
  // Maior tela primeiro: é onde o layout está completo.
  [...screenBoxes]
    .sort((a, b) => b.width - a.width)
    .forEach(collectInstanceWidths);
  const symbolWidth = (id: string): number => {
    // Instância oculta mede 0: fora da mediana, senão o símbolo
    // nasce 0×0.
    const widths = [...(instanceWidths.get(id) ?? [])]
      .filter((width) => width > 0)
      .sort((a, b) => a - b);
    if (!widths.length) return 360;
    return widths[Math.floor(widths.length / 2)] ?? 360;
  };

  // Coleção Theme com modes Claro/Escuro na página interna, emitida
  // ANTES de símbolos/telas que usam as variáveis: conjunto definido
  // só no fim do arquivo fez o Figma real renderizar frame claro
  // preto com Theme=Claro.
  if (variableNames.length) {
    const internalGuid = guidOf(1, ctx.nextLocal++);
    ctx.internalGuid = internalGuid;
    ctx.nodes.push({
      ...rootFields("Internal Only Canvas", "CANVAS"),
      guid: internalGuid,
      parentIndex: { guid: guidOf(0, 0), position: siblingPosition(1) },
      visible: false,
      internalOnly: true,
    });
    const lightMode = guidOf(2, 1);
    const darkMode = guidOf(2, 2);
    ctx.nodes.push({
      guid: guidOf(1, collectionLocal),
      phase: "CREATED",
      parentIndex: { guid: internalGuid, position: siblingPosition(0) },
      type: "VARIABLE_SET",
      name: "Theme",
      isPublishable: true,
      version: "1:1",
      userFacingVersion: "1:1",
      isCollectionExtendable: true,
      sortPosition: siblingPosition(0),
      variableSetModes: [
        { id: lightMode, name: "Claro", sortPosition: siblingPosition(0) },
        { id: darkMode, name: "Escuro", sortPosition: siblingPosition(1) },
      ],
    });
    variableNames.forEach((name, index) => {
      const lightValue = bundle.theme.light[name] ?? "";
      const darkValue = bundle.theme.dark[name] ?? "";
      const lightColor = basicColor(lightValue);
      const darkColor = basicColor(darkValue);
      const isColor = lightColor !== null || darkColor !== null;
      const dataFor = (value: string, color: Rgba | null): FigNodeChange =>
        isColor
          ? {
              value: { colorValue: color ?? { r: 0, g: 0, b: 0, a: 1 } },
              dataType: "COLOR",
              resolvedDataType: "COLOR",
            }
          : {
              value: { textValue: value },
              dataType: "STRING",
              resolvedDataType: "STRING",
            };
      ctx.nodes.push({
        guid: ctx.variables.get(name)?.guid ?? guidOf(1, ctx.nextLocal++),
        phase: "CREATED",
        parentIndex: {
          guid: internalGuid,
          position: siblingPosition(index + 1),
        },
        type: "VARIABLE",
        name: name.replace(/^--/, ""),
        isPublishable: true,
        version: "1:1",
        userFacingVersion: "1:1",
        sortPosition: siblingPosition(index + 1),
        variableSetID: { guid: guidOf(1, collectionLocal) },
        variableResolvedType: isColor ? "COLOR" : "STRING",
        variableDataValues: {
          entries: [
            {
              modeID: lightMode,
              variableData: dataFor(lightValue, lightColor),
            },
            { modeID: darkMode, variableData: dataFor(darkValue, darkColor) },
          ],
        },
        variableScopes: ["ALL_SCOPES"],
      });
    });
  }

  // Componentes primeiro (SYMBOL); instâncias apontam pra eles.
  let pageIndex = 0;
  let componentY = 0;
  let widestSymbol = 0;
  // Menor-primeiro tambem na emissao: simbolo aninhado (arquivos
  // dentro do painel) precisa existir antes do pai compor a
  // instancia dele; pai primeiro nascia com copia plain dentro.
  const subtreeNodes = (node: CaptureNode): number =>
    1 + node.children.reduce((sum, child) => sum + subtreeNodes(child), 0);
  const orderedComponents = [...bundle.components].sort(
    (a, b) => subtreeNodes(a.model) - subtreeNodes(b.model),
  );
  for (const component of orderedComponents) {
    // Símbolo nasce dos paints do modelo, capturado numa tela de um
    // tema só: emitir assumindo o padrão casava título claro com
    // token escuro e invertia os dois modes. Tema do modelo manda;
    // bundle antigo sem proveniência infere pelas cores.
    ctx.currentTheme =
      component.modelTheme ??
      inferModelTheme(ctx, component.model, defaultTheme(bundle));
    const nodesBefore = ctx.nodes.length;
    ctx.collectingTexts = [];
    ctx.collectingImages = [];
    ctx.collectingNodes = [];
    const modelPath = `${component.model.tag}.${component.model.classes[0] ?? ""}`;
    ctx.currentPath = modelPath;
    const modelTexts = new Map<string, string>();
    const modelImages = new Map<string, CaptureNode>();
    const modelHidden = new Map<string, boolean>();
    structuralPaths(component.model, modelPath, modelTexts, modelImages);
    symbolHiddenPaths(component.model, modelPath, false, modelHidden);
    ctx.textPathQueue = [...modelTexts.keys()];
    ctx.imagePathQueue = [...modelImages.keys()];
    ctx.viewport = { width: 1366, height: 768 };
    const width = symbolWidth(component.id);
    widestSymbol = Math.max(widestSymbol, width);
    // Modelo cujas ocorrências nascem ocultas mediria 0×0: o símbolo
    // é a definição, então desoculta o clone antes de medir/emitir.
    const model = revealModelGeometry(unhideModel(component.model));
    const modelBox = measureNode(model, width, ctx.viewport, {
      forcedWidth: width,
    });
    const size = emitNode(
      ctx,
      model,
      pageGuid,
      pageIndex++,
      0,
      componentY,
      modelBox,
      true,
    );
    // Geometria revelada, visibilidade do símbolo (raiz forçada
    // visível, motivo próprio abaixo dela): filho oculto por
    // motivo próprio volta a nascer oculto, com caixa real pra
    // instância que o liga via override; filho só herdando o
    // oculto da raiz (dialog fechado) desenha na definição.
    const emittedByGuid = new Map(
      ctx.nodes
        .slice(nodesBefore)
        .map((node) => [JSON.stringify(node.guid), node]),
    );
    for (const collected of ctx.collectingNodes ?? []) {
      const originallyHidden = modelHidden.get(collected.path);
      if (originallyHidden === undefined) continue;
      collected.hidden = originallyHidden;
      if (originallyHidden && collected.path !== modelPath) {
        const emitted = emittedByGuid.get(JSON.stringify(collected.guid));
        if (emitted) emitted.visible = false;
      }
    }
    // Mode ancorado no simbolo e em todo descendente, igual aos
    // nos inline da tela: heranca de mode nao e honrada na
    // importacao e o mode da instancia nao alcanca o conteudo do
    // simbolo — sem ancora o simbolo resolve no primeiro mode
    // (Claro) e o sol escuro sumia na caixinha do header pc.
    if (variableNames.length)
      for (const emitted of ctx.nodes.slice(nodesBefore))
        emitted.variableModeBySetMap = modeMapFor(
          collectionLocal,
          ctx.currentTheme,
        );
    const symbol = ctx.nodes[nodesBefore];
    if (symbol) {
      symbol.type = "SYMBOL";
      symbol.name = component.name;
      symbol.isSymbolPublishable = true;
      symbol.isPublishable = true;
      const symbolInfo = {
        guid: symbol.guid as FigGuidParts,
        size,
        name: component.instanceName ?? component.name,
        texts: ctx.collectingTexts ?? [],
        images: ctx.collectingImages ?? [],
        nodes: ctx.collectingNodes ?? [],
      };
      ctx.symbols.set(component.id, symbolInfo);
      // Id base aponta pra variante inicial, nao pra primeira
      // emitida: a ordem menor-primeiro emite a variante menor
      // antes, e registrar ela fazia a instancia da pagina
      // comparar tamanho com a variante errada — painel nascia
      // inline sem instancia pra trocar (Figma real 2026-12-29,
      // clique morto nas abas).
      const baseId = component.id.split(":")[0] as string;
      if (baseId !== component.id && component.initialVariant) {
        ctx.symbols.set(baseId, symbolInfo);
      }
    }
    delete ctx.collectingTexts;
    delete ctx.collectingImages;
    delete ctx.collectingNodes;
    delete ctx.currentPath;
    delete ctx.textPathQueue;
    delete ctx.imagePathQueue;
    componentY += size.height + 80;
  }

  let screenX = widestSymbol + 160;
  bundle.screens.forEach((screen, screenIndex) => {
    ctx.viewport = {
      width: screen.size.width,
      height: screen.size.height,
    };
    const rootBox = screenBoxes[screenIndex] ?? {
      width: screen.size.width,
      height: screen.size.height,
      children: [],
    };
    // Frame com a altura da página inteira, não do viewport: o
    // conteúdo não transborda pra baixo do frame.
    const frameHeight = Math.max(screen.size.height, rootBox.height);
    // Tema da tela manda no mode explícito do frame e no fundo
    // literal: frame claro nasce claro, não escuro esperando o mode
    // padrão da coleção.
    const screenTheme: ThemeName | null =
      screen.themeName === "light" || screen.themeName === "dark"
        ? screen.themeName
        : screen.size.name.includes("light")
          ? "light"
          : screen.size.name.includes("dark")
            ? "dark"
            : null;
    ctx.currentTheme = screenTheme ?? defaultTheme(bundle);
    const screenBackground =
      (screenTheme ? basicColor(bundle.theme[screenTheme]["--page"]) : null) ??
      pageBackground;
    const rootMargin = marginsOf(screen.root, screen.size.width);
    const frame: FigNodeChange = {
      ...commonFields(
        ctx,
        pageGuid,
        pageIndex++,
        "FRAME",
        `${screen.route} · ${screen.size.name}`,
        { width: screen.size.width, height: frameHeight },
        screenX,
        0,
        true,
      ),
      // Fundo da tela no fill do proprio frame (Bruno,
      // 2026-12-29), nunca retangulo separado. Ligado em --page:
      // literal escuro nao troca
      // com o mode e o texto ligado vira invisivel no Claro
      // (comparador color-token-theme). O fallback literal do
      // paint e a cor do tema da tela; Escuro e o mode inicial.
      fillPaints: [
        solidPaint(screenBackground, ctx.variables.get("--page") ?? null),
      ],
      strokePaints: [],
      frameMaskDisabled: false,
      // Frame da tela e Auto Layout vertical envolvendo o
      // conteudo (Bruno, 2026-12-29): altura hug
      // (RESIZE_TO_FIT), nunca fixa em 5398; largura fixa e o
      // breakpoint. Margem da raiz vira padding do frame.
      stackMode: "VERTICAL",
      stackWrap: "NO_WRAP",
      stackSpacing: 0,
      stackHorizontalPadding: rootMargin.left,
      stackVerticalPadding: rootMargin.top,
      stackPaddingRight: 0,
      stackPaddingBottom: 0,
      stackPrimarySizing: "RESIZE_TO_FIT",
      stackCounterSizing: "FIXED",
      stackPrimaryAlignItems: "MIN",
      stackCounterAlignItems: "MIN",
      stackCounterAlignContent: "AUTO",
      stackLayoutVersion: 1,
      ...(variableNames.length && screenTheme
        ? { variableModeBySetMap: modeMapFor(collectionLocal, screenTheme) }
        : {}),
      fillGeometry: [
        {
          windingRule: "NONZERO",
          commandsBlob: registerBlob(
            ctx,
            rectangleBlob(screen.size.width, frameHeight, 0),
          ),
          styleID: 0,
        },
      ],
    };
    ctx.nodes.push(frame);
    const nodesBeforeRoot = ctx.nodes.length;
    // Frame e raiz nunca nascem ocultos: a tela base é o estado
    // visível, o que quer que a captura tenha marcado na raiz.
    // Filhos mantêm a visibilidade capturada.
    emitNode(
      ctx,
      { ...unhideModel(screen.root), hidden: false },
      frame.guid as FigGuidParts,
      0,
      rootMargin.left,
      rootMargin.top,
      rootBox,
      false,
    );
    // Modo do tema ancorado em TODO nó da tela, não só frame/raiz:
    // herança de mode dos ancestrais não é honrada na importação, e
    // frame escuro já renderizou com conteúdo claro. Instâncias
    // também; o conteúdo do símbolo ancora no tema do modelo
    // (acima), porque o mode da instância não o alcança.
    if (variableNames.length && screenTheme)
      for (const emitted of ctx.nodes.slice(nodesBeforeRoot))
        emitted.variableModeBySetMap = modeMapFor(collectionLocal, screenTheme);
    screenX += screen.size.width + 120;
  });

  // Variaveis derivadas token+alfa nascem sob demanda durante a
  // emissao; o no VARIABLE entra logo apos as do tema, antes de
  // simbolo/tela que usa o paint ligado.
  if (ctx.alphaVariables.size && ctx.internalGuid) {
    const themeVarCount = ctx.nodes.filter(
      (node) => node.type === "VARIABLE",
    ).length;
    const insertAt =
      ctx.nodes.findIndex((node) => node.type === "VARIABLE_SET") +
      1 +
      themeVarCount;
    const alphaNodes: FigNodeChange[] = [...ctx.alphaVariables.values()].map(
      (entry, index) => {
        const colorFor = (theme: ThemeName): Rgba => {
          const raw = ctx.themeValues[theme].get(entry.token.name);
          const parsed = raw ? parseCssColor(raw) : null;
          return parsed
            ? { ...parsed, a: entry.alpha }
            : { r: 0, g: 0, b: 0, a: entry.alpha };
        };
        return {
          guid: entry.ref.guid,
          phase: "CREATED",
          parentIndex: {
            guid: ctx.internalGuid as FigGuidParts,
            position: siblingPosition(1000 + index),
          },
          type: "VARIABLE",
          name: `${entry.token.name.replace(/^--/, "")}/${Math.round(entry.alpha * 100)}`,
          isPublishable: true,
          version: "1:1",
          userFacingVersion: "1:1",
          sortPosition: siblingPosition(1000 + index),
          variableSetID: { guid: guidOf(1, ctx.themeCollectionLocal) },
          variableResolvedType: "COLOR",
          variableDataValues: {
            entries: [
              {
                modeID: guidOf(2, 1),
                variableData: {
                  value: { colorValue: colorFor("light") },
                  dataType: "COLOR",
                  resolvedDataType: "COLOR",
                },
              },
              {
                modeID: guidOf(2, 2),
                variableData: {
                  value: { colorValue: colorFor("dark") },
                  dataType: "COLOR",
                  resolvedDataType: "COLOR",
                },
              },
            ],
          },
          variableScopes: ["ALL_SCOPES"],
        };
      },
    );
    ctx.nodes.splice(insertAt, 0, ...alphaNodes);
  }
  stripOrphanStackFields(ctx.nodes);
  return {
    type: "NODE_CHANGES",
    sessionID: 0,
    nodeChanges: ctx.nodes,
    blobs: ctx.blobs.map((bytes) => ({ bytes })),
  };
}

export function generateFig(bundle: CaptureBundle): Uint8Array {
  const message = bundleToMessage(bundle);
  return writeFig(
    FIG_SCHEMA,
    "Message",
    message as FigMessage,
    101,
    lastContext?.images,
    bundle.project.name,
  );
}

// ---------------------------------------------------------------------
// Pagina unica REAL (Bruno, 2026-12-28 12:53): o .fig do bundle
// mostra o site capturado, nao prova sintetica. Reusa a emissao
// fiel de nos (geometria, fills, textos, fontes, imagens, icones)
// com tres frames (mobile/tablet/pc, tema escuro pt-BR como o site
// abre) e os componentes nomeados organizados na mesma pagina.
// Tema/idioma/estado nao geram frame: sao mode/variante.
// ---------------------------------------------------------------------

function cloneCaptureNode(
  node: CaptureNode,
  keptComponentIds: Set<string>,
): CaptureNode {
  const clone: CaptureNode = {
    ...node,
    classes: [...node.classes],
    styles: { ...node.styles },
    children: node.children.map((child) =>
      cloneCaptureNode(child, keptComponentIds),
    ),
  };
  if (clone.component && !keptComponentIds.has(clone.component)) {
    delete clone.component;
  }
  return clone;
}

function findCaptureNode(
  root: CaptureNode,
  predicate: (node: CaptureNode) => boolean,
): CaptureNode | null {
  if (predicate(root)) return root;
  for (const child of root.children) {
    const found = findCaptureNode(child, predicate);
    if (found) return found;
  }
  return null;
}

export interface SinglePageFig {
  bytes: Uint8Array;
  limitations: string[];
  substitutedPanels: string[];
  frames: string[];
  components: string[];
}

/** Mensagem fiel da pagina unica antes de virar bytes: o emissor
 * unificado (plan-fig) funde a mecanica do plano (variantes,
 * locale, reactions) nesta mesma mensagem — um caminho so. */
export interface SinglePageMessage {
  message: FigMessage;
  images: Map<string, Uint8Array> | undefined;
  limitations: string[];
  /** Abas cujo painel veio da tela de estado inicializada:
   * dado tipado pro comparador, nunca regex sobre a limitacao. */
  substitutedPanels: string[];
  frames: string[];
  components: string[];
}

export function singlePageMessage(
  rawBundle: CaptureBundle,
  route?: string,
): SinglePageMessage {
  const limitations: string[] = [];
  const substitutedPanels: string[] = [];
  const targetRoute = route ?? rawBundle.screens[0]?.route;
  const plain = rawBundle.screens.filter(
    (screen) => screen.route === targetRoute && screen.state === undefined,
  );
  const breakpointOf = (screen: (typeof plain)[number]): string => {
    const base = screen.size.name.split("·")[0] ?? screen.size.name;
    return base === "wide" ? "pc" : base;
  };
  // Frame inicial e o site como abre: escuro, pt-BR. Sem essa
  // combinacao, cai pra primeira tela do breakpoint nomeando.
  const screens = ["mobile", "tablet", "pc"].flatMap((breakpoint) => {
    const candidates = plain.filter(
      (screen) => breakpointOf(screen) === breakpoint,
    );
    const chosen =
      candidates.find(
        (screen) => screen.themeName === "dark" && screen.language === "pt-BR",
      ) ??
      candidates.find((screen) => screen.themeName === "dark") ??
      candidates[0];
    if (!chosen) {
      limitations.push(`sem tela capturada do breakpoint ${breakpoint}`);
      return [];
    }
    if (chosen.themeName !== "dark" || chosen.language !== "pt-BR") {
      limitations.push(
        `frame ${breakpoint} em ${chosen.themeName ?? "?"}/${chosen.language ?? "?"}: captura sem dark/pt-BR nesse breakpoint`,
      );
    }
    return [chosen];
  });

  // Componentes da pagina: landmarks/dialog genericos + eixo de
  // estado derivado das telas (barra e painel separados, issue
  // #55). Secao e frame que contem instancias, nunca variante;
  // nenhum nome/classe de site decide componente aqui.
  const clonedScreens = rawBundle.screens.map((screen) => ({
    ...screen,
    root: cloneCaptureNode(screen.root, new Set()),
  }));
  const stateDrafts = detectStateComponents(clonedScreens);
  const byName = new Map<
    string,
    { width: number; component: CaptureBundle["components"][number] }
  >();
  for (const component of rawBundle.components) {
    const name = semanticComponentName(component.model);
    if (name === null) continue;
    const width = component.model.rect?.width ?? 0;
    const existing = byName.get(name);
    if (!existing || width > existing.width) {
      byName.set(name, { width, component: { ...component, name } });
    }
  }
  const pcScreen = screens.find(
    (screen) => breakpointOf(screen) === "pc" && screen.themeName === "dark",
  );
  const components = [...byName.values()].map((entry) => {
    const component = entry.component;
    if (!pcScreen || component.modelTheme === "dark") return component;
    const darkModel = findCaptureNode(
      pcScreen.root,
      (node) => semanticComponentName(node) === component.name,
    );
    return darkModel
      ? { ...component, model: darkModel, modelTheme: "dark" as const }
      : component;
  });
  const stateIdByNode = new Map<CaptureNode, string>();
  for (const draft of stateDrafts) {
    const id = `state-${draft.stateAxis}-${draft.componentKind}`;
    for (const node of draft.nodes) {
      node.component = id;
      stateIdByNode.set(node, id);
    }
    components.push({
      id,
      name: draft.name,
      nameProvenance: draft.nameProvenance,
      occurrences: draft.occurrences,
      componentKind: draft.componentKind,
      stateAxis: draft.stateAxis,
      variantModels: draft.variantModels,
      variants: draft.variantModels.map((variant) => variant.name),
      evidence: ["state-diff"],
      modelTheme: draft.modelTheme ?? "dark",
      model: draft.model,
    });
    if (draft.componentKind === "tab-panels") {
      for (const variant of draft.variantModels) {
        substitutedPanels.push(variant.name);
      }
      limitations.push(
        `${draft.name}: painel de cada variante vem da tela de estado inicializada (diff generico), sem casca oculta da base`,
      );
    }
  }
  // Componente aninhado dentro da variante de outro (arquivos
  // dentro do painel): o clone da variante perdeu a marcacao;
  // caminha fonte e clone em paralelo copiando o id do menor.
  const propagateNested = (source: CaptureNode, model: CaptureNode): void => {
    const nestedId = stateIdByNode.get(source);
    if (nestedId && model.component === undefined) model.component = nestedId;
    source.children.forEach((child, index) => {
      const modelChild = model.children[index];
      if (modelChild) propagateNested(child, modelChild);
    });
  };
  for (const draft of stateDrafts)
    for (const variant of draft.variantModels)
      if (variant.source) propagateNested(variant.source, variant.model);

  // Painel oculto e variante, nao elemento da pagina: sai das
  // arvores dos frames (heading e barra ficam, painel visivel
  // vira instancia). Sem isso o frame carregava todos os paineis
  // ocultos como elementos extras.
  const hiddenPanelNodes = new Set<CaptureNode>();
  for (const draft of stateDrafts) {
    if (draft.componentKind !== "tab-panels") continue;
    for (const node of draft.nodes) {
      if (node.hidden) hiddenPanelNodes.add(node);
    }
  }
  const pruneHiddenPanels = (node: CaptureNode): void => {
    node.children = node.children.filter(
      (child) => !hiddenPanelNodes.has(child),
    );
    for (const child of node.children) pruneHiddenPanels(child);
  };
  for (const screen of clonedScreens) pruneHiddenPanels(screen.root);
  const frameScreens = screens.map((screen) => {
    const cloned = clonedScreens.find(
      (candidate) =>
        candidate.route === screen.route &&
        candidate.size.name === screen.size.name &&
        candidate.themeName === screen.themeName &&
        candidate.language === screen.language &&
        candidate.state === screen.state,
    );
    return cloned ?? screen;
  });
  const keptIds = new Set(components.map((component) => component.id));
  const bundle: CaptureBundle = {
    ...rawBundle,
    screens: frameScreens.map((screen) => ({
      ...screen,
      root: cloneCaptureNode(screen.root, keptIds),
    })),
    components: components.map((component) => ({
      ...component,
      model: cloneCaptureNode(component.model, keptIds),
      ...(component.variantModels
        ? {
            variantModels: component.variantModels.map((variant) => ({
              ...variant,
              model: cloneCaptureNode(variant.model, keptIds),
            })),
          }
        : {}),
    })),
  };

  const message = bundleToMessage(bundle);
  const nodes = (message.nodeChanges ?? []) as FigNodeChange[];
  const canvas = nodes.find(
    (node) => node.type === "CANVAS" && !node.internalOnly,
  );
  if (!canvas) throw new Error("emissao real sem pagina visivel");
  canvas.name = "briefingjs";
  const canvasGuid = canvas.guid as FigGuidParts;

  const symbols = nodes.filter((node) => node.type === "SYMBOL");
  const frames = nodes.filter(
    (node) =>
      node.type === "FRAME" &&
      (node.parentIndex as FigNodeChange | undefined)?.guid !== undefined &&
      JSON.stringify((node.parentIndex as FigNodeChange).guid) ===
        JSON.stringify(canvasGuid) &&
      String(node.name).includes("·"),
  );

  // Organizacao da pagina unica: area de componentes em cima
  // (simbolos empilhados com respiro), frames lado a lado abaixo.
  const gap = 120;
  const labelHeight = 80;
  let componentY = labelHeight;
  for (const symbol of symbols) {
    const size = symbol.size as { x: number; y: number } | undefined;
    symbol.transform = translationMatrix(32, componentY);
    componentY += (size?.y ?? 0) + gap;
  }
  const framesY = componentY + gap;
  let frameX = 32;
  const frameNames: string[] = [];
  for (const frame of frames) {
    const size = frame.size as { x: number; y: number };
    const breakpoint =
      size.x <= 500 ? "mobile" : size.x <= 900 ? "tablet" : "pc";
    frame.name = `${targetRoute ?? "/"} ${breakpoint}`;
    frameNames.push(frame.name);
    frame.transform = translationMatrix(frameX, framesY + labelHeight);
    if (breakpoint === "pc") {
      frame.prototypeStartingPoint = {
        name: "briefingjs",
        description: `${targetRoute ?? "/"} pc`,
        position: siblingPosition(0),
      };
      canvas.prototypeStartNodeID = frame.guid as FigGuidParts;
    }
    frameX += size.x + gap;
  }

  // Rotulos das areas, texto simples atras do conteudo.
  let nextLocal =
    Math.max(
      0,
      ...nodes.map((node) => (node.guid as FigGuidParts).localID ?? 0),
    ) + 1;
  let labelIndex = 10000;
  const label = (name: string, text: string, x: number, y: number): void => {
    nodes.push({
      guid: guidOf(1, nextLocal++),
      phase: "CREATED",
      parentIndex: {
        guid: canvasGuid,
        position: siblingPosition(labelIndex++),
      },
      type: "TEXT",
      name,
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: "NORMAL",
      size: { x: 600, y: 44 },
      transform: translationMatrix(x, y),
      strokeWeight: 0,
      strokeAlign: "INSIDE",
      strokeJoin: "MITER",
      horizontalConstraint: "MIN",
      verticalConstraint: "MIN",
      fillPaints: [
        {
          type: "SOLID",
          color: { r: 0.35, g: 0.35, b: 0.38, a: 1 },
          opacity: 1,
          visible: true,
          blendMode: "NORMAL",
        },
      ],
      strokePaints: [],
      fontSize: 32,
      fontName: { family: "Inter", style: "Semi Bold", postscript: "" },
      lineHeight: { value: 140, units: "PERCENT" },
      letterSpacing: { value: 0, units: "PIXELS" },
      textAlignHorizontal: "LEFT",
      textAlignVertical: "TOP",
      textAutoResize: "HEIGHT",
      textCase: "ORIGINAL",
      textDecoration: "NONE",
      autoRename: false,
      textData: { characters: text, lines: textLines(text) },
    });
  };
  label("label/components", "components", 32, 16);
  label("label/frames", "frames", 32, framesY + 16);
  let labelX = 32;
  for (const frame of frames) {
    const size = frame.size as { x: number; y: number };
    label(
      `label/frame-${String(frame.name).split(" ").pop()}`,
      String(frame.name).split(" ").pop() ?? "",
      labelX,
      framesY + labelHeight - 48,
    );
    labelX += size.x + gap;
  }

  // Tema clicavel na pagina unica: mode explicito ancorado em todo
  // no (variableModeBySetMap) vence a action set-variable-mode e
  // mata o clique (doc oficial Figma). A pagina unica nasce no
  // tema em que o site abre (escuro): Escuro vira o primeiro mode
  // da colecao (o inicial no Auto) e nenhuma ancora sobra — o
  // clique troca pra Claro e alcanca todo paint ligado.
  const themeSet = nodes.find((node) => node.type === "VARIABLE_SET");
  if (themeSet && Array.isArray(themeSet.variableSetModes)) {
    const modes = themeSet.variableSetModes as FigNodeChange[];
    modes.sort((a, b) =>
      String(a.name) === "Escuro" ? -1 : String(b.name) === "Escuro" ? 1 : 0,
    );
    modes.forEach((mode, index) => {
      mode.sortPosition = siblingPosition(index);
    });
  }
  for (const node of nodes) delete node.variableModeBySetMap;
  stripOrphanStackFields(nodes);
  limitations.push(
    "frames iniciais dark/pt-BR com conteudo capturado; tema por mode sem ancora (Escuro inicial) e mecanica de variantes/locale fundida pelo emissor unificado; tema clicou escuro->claro no Figma real da equipe Vectora em 2026-12-28 (Starter nao bloqueou a action), idioma/aba seguem prova separada",
  );
  return {
    message: message as FigMessage,
    images: lastContext?.images,
    limitations,
    substitutedPanels,
    frames: frameNames,
    components: symbols.map((symbol) => String(symbol.name)),
  };
}

export function generateSinglePageFig(
  rawBundle: CaptureBundle,
  route?: string,
): SinglePageFig {
  const single = singlePageMessage(rawBundle, route);
  return {
    bytes: writeFig(
      FIG_SCHEMA,
      "Message",
      single.message,
      101,
      single.images,
      "briefingjs",
    ),
    limitations: single.limitations,
    substitutedPanels: single.substitutedPanels,
    frames: single.frames,
    components: single.components,
  };
}

// ---------------------------------------------------------------------
// .fig unido: várias páginas num arquivo só. Cada bundle vira sua
// página (CANVAS) com GUIDs remapeados pra sessão própria, blobs
// deslocados, imagens unidas e uma página interna só pras
// variáveis. Coleção única quando os tokens (nome + valores
// claro/escuro) são os mesmos entre páginas; quando diferem, cada
// página mantém a sua, renomeada "Theme (página)".
// ---------------------------------------------------------------------

export interface FigPage {
  /** Nome da página no Figma (ex.: "lab-html"). */
  name: string;
  bundle: CaptureBundle;
}

export interface MergedFig {
  bytes: Uint8Array;
  pages: string[];
  /** Coleções de variáveis no arquivo final. */
  collections: string[];
  warnings: string[];
}

const FREE_PAGE_LIMIT = 3;

type GuidValue = { sessionID: number; localID: number };

function isGuidValue(value: unknown): value is GuidValue {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as FigGuidParts).sessionID === "number" &&
    typeof (value as FigGuidParts).localID === "number" &&
    Object.keys(value as FigGuidParts).length === 2
  );
}

const guidKey = (guid: GuidValue): string =>
  `${guid.sessionID}:${guid.localID}`;

// Assinatura dos tokens de um bundle (nome + par claro/escuro).
function themeSignature(bundle: CaptureBundle): string {
  return themeVariableNames(bundle)
    .map(
      (name) =>
        `${name}=${bundle.theme.light[name] ?? ""}|${bundle.theme.dark[name] ?? ""}`,
    )
    .join(";");
}

interface SharedCollection {
  setGuid: GuidValue;
  vars: Map<string, GuidValue>;
  modes: Map<string, GuidValue>;
}

export function mergeFigPages(
  pages: FigPage[],
  options: { fileName?: string; pageLimit?: number } = {},
): MergedFig {
  if (!pages.length) throw new Error("mergeFigPages: nenhuma página pra unir");
  const limit = options.pageLimit ?? FREE_PAGE_LIMIT;
  const warnings: string[] = [];
  if (pages.length > limit)
    warnings.push(
      `${pages.length} páginas num file só passa do limite de ${limit} páginas do plano gratuito do Figma: o file é emitido mesmo assim, mas importar/publicar pode exigir plano pago ou dividir em arquivos de até ${limit} páginas`,
    );
  const seenNames = new Set<string>();
  for (const page of pages) {
    if (seenNames.has(page.name))
      warnings.push(
        `página duplicada "${page.name}": names iguais confundem no painel de páginas do Figma`,
      );
    seenNames.add(page.name);
  }

  // Mensagem de cada página capturando as imagens dela (o contexto
  // da última conversão é sobrescrito a cada bundleToMessage).
  const sources = pages.map((page) => {
    const message = bundleToMessage(page.bundle);
    return {
      ...page,
      message,
      images: new Map(lastContext?.images ?? []),
      signature: themeSignature(page.bundle),
    };
  });

  const nodes: FigNodeChange[] = [];
  const blobs: { bytes: Uint8Array }[] = [];
  const images = new Map<string, Uint8Array>();
  const collections: string[] = [];
  // Coleção compartilhada por assinatura: a primeira página com
  // aqueles tokens é a dona; as seguintes reaproveitam.
  const collectionBySignature = new Map<string, SharedCollection>();
  let internalGuid: GuidValue | null = null;
  let internalPosition = 0;

  sources.forEach((source, index) => {
    // Sessões próprias por página: nós 10+2i, modes 11+2i.
    // Documento 0:0 é um só; página vira 0:(1+índice).
    const nodeSession = 10 + index * 2;
    const modeSession = 11 + index * 2;
    const remapped = new Map<string, GuidValue>();
    const remap = (guid: GuidValue): GuidValue => {
      const key = guidKey(guid);
      const existing = remapped.get(key);
      if (existing) return existing;
      let next: GuidValue;
      if (guid.sessionID === 0 && guid.localID === 0)
        next = { sessionID: 0, localID: 0 };
      else if (guid.sessionID === 0)
        next = { sessionID: 0, localID: 1 + index };
      else if (guid.sessionID === 2)
        next = { sessionID: modeSession, localID: guid.localID };
      else next = { sessionID: nodeSession, localID: guid.localID };
      remapped.set(key, next);
      return next;
    };

    const changes = (source.message.nodeChanges as FigNodeChange[]) ?? [];
    const setNode = changes.find((node) => node.type === "VARIABLE_SET");
    const varNodes = changes.filter((node) => node.type === "VARIABLE");
    const shared =
      source.signature && setNode
        ? collectionBySignature.get(source.signature)
        : undefined;
    const reuses = Boolean(shared && setNode);
    if (reuses && shared && setNode) {
      // Paints/modes desta página apontam pra coleção dona.
      remapped.set(guidKey(setNode.guid as GuidValue), shared.setGuid);
      for (const varNode of varNodes) {
        const owner = shared.vars.get(String(varNode.name));
        if (owner) remapped.set(guidKey(varNode.guid as GuidValue), owner);
      }
      const modes = Array.isArray(setNode.variableSetModes)
        ? (setNode.variableSetModes as FigVariableMode[])
        : [];
      for (const mode of modes) {
        const owner = shared.modes.get(String(mode.name));
        if (owner && isGuidValue(mode.id))
          remapped.set(guidKey(mode.id), owner);
      }
    }

    const blobOffset = blobs.length;
    for (const blob of (source.message.blobs as { bytes: Uint8Array }[]) ?? [])
      blobs.push(blob);
    for (const [key, bytes] of source.images) images.set(key, bytes);

    const cloneValue = (value: unknown): KiwiValue => {
      if (Array.isArray(value)) return value.map(cloneValue);
      if (isGuidValue(value)) return { ...remap(value) };
      if (typeof value === "object" && value !== null) {
        const output: FigNodeChange = {};
        for (const [key, entry] of Object.entries(value as FigNodeChange))
          output[key] =
            (key === "commandsBlob" || key === "vectorNetworkBlob") &&
            typeof entry === "number"
              ? entry + blobOffset
              : cloneValue(entry);
        return output;
      }
      return value as KiwiValue;
    };

    for (const change of changes) {
      if (change.type === "DOCUMENT") {
        if (index === 0) nodes.push(cloneValue(change) as FigNodeChange);
        continue;
      }
      if (change.type === "CANVAS" && change.internalOnly) {
        // Uma página interna só: a primeira fica, as outras somem e
        // as variáveis delas são reparentadas pra ela.
        if (!internalGuid) {
          const internal = cloneValue(change) as FigNodeChange;
          internalGuid = internal.guid as GuidValue;
          internal.parentIndex = {
            guid: guidOf(0, 0),
            position: siblingPosition(sources.length),
          };
          nodes.push(internal);
        } else {
          remapped.set(guidKey(change.guid as GuidValue), internalGuid);
        }
        continue;
      }
      if (
        reuses &&
        (change.type === "VARIABLE_SET" || change.type === "VARIABLE")
      )
        continue;
      const node = cloneValue(change) as FigNodeChange;
      if (node.type === "CANVAS") {
        node.name = source.name;
        node.parentIndex = {
          guid: guidOf(0, 0),
          position: siblingPosition(index),
        };
      }
      if (node.type === "VARIABLE_SET") {
        const collectionName =
          sources.filter((candidate) => candidate.signature).length > 1 &&
          new Set(sources.map((candidate) => candidate.signature)).size > 1
            ? `Theme (${source.name})`
            : "Theme";
        node.name = collectionName;
        collections.push(collectionName);
        if (internalGuid)
          node.parentIndex = {
            guid: { ...internalGuid },
            position: siblingPosition(internalPosition++),
          };
        if (source.signature && !collectionBySignature.has(source.signature)) {
          const vars = new Map<string, GuidValue>();
          for (const varNode of varNodes)
            vars.set(String(varNode.name), remap(varNode.guid as GuidValue));
          const modes = new Map<string, GuidValue>();
          const sourceModes = Array.isArray(setNode?.variableSetModes)
            ? (setNode.variableSetModes as FigVariableMode[])
            : [];
          for (const mode of sourceModes)
            if (isGuidValue(mode.id))
              modes.set(String(mode.name), remap(mode.id));
          collectionBySignature.set(source.signature, {
            setGuid: node.guid as GuidValue,
            vars,
            modes,
          });
        }
      }
      if (node.type === "VARIABLE" && internalGuid)
        node.parentIndex = {
          guid: { ...internalGuid },
          position: siblingPosition(internalPosition++),
        };
      nodes.push(node);
    }
  });

  const message: FigMessage = {
    type: "NODE_CHANGES",
    sessionID: 0,
    nodeChanges: nodes,
    blobs,
  };
  return {
    bytes: writeFig(
      FIG_SCHEMA,
      "Message",
      message,
      101,
      images,
      options.fileName ?? "briefingjs-merged",
    ),
    pages: pages.map((page) => page.name),
    collections,
    warnings,
  };
}
