import type { Bundle } from "../core/contracts.ts";
export function report(bundle: Bundle): string { return `# Briefing\n\nBuilder: ${bundle.manifest.builder}\nEntidades: ${bundle.entities.length}\nFigma real: ${bundle.manifest.figmaReal}\n`; }
