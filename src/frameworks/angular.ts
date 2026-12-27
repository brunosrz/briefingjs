// Angular (labs/angular placeholder): angular.json + *.component.ts; planned PrimeNG/ECharts/Leaflet/ngx-monaco.

import type { AngularState } from "../vtypes/frameworks.js";
import { filesMatching } from "../vtypes/project.js";
import {
  componentsFromFiles,
  configFilesOf,
  evidenceOf,
  type FrameworkHandler,
  frameworkFrame,
  hasDependency,
  hasFile,
  routesFromFiles,
} from "./common.js";

export const angularHandler: FrameworkHandler<AngularState> = {
  kind: "angular",
  priority: 30,
  labs: ["angular"],
  detect: (evidence) =>
    hasFile(evidence, "angular.json") !== null ||
    hasDependency(evidence, "@angular/core") !== null,
  extract: (evidence) => {
    const componentFiles = filesMatching(evidence, /\.component\.ts$/);
    return {
      kind: "angular",
      componentFiles: componentFiles.length,
      routes: routesFromFiles(filesMatching(evidence, /\.routes\.ts$/), [
        "src/app/",
      ]),
      components: componentsFromFiles(evidence, /\.component\.ts$/),
      configFiles: configFilesOf(evidence, ["angular", "nx"]),
      evidence: evidenceOf(evidence, ["@angular/core"], ["angular", "nx"]),
      labs: ["angular"],
    };
  },
  emit: (state) =>
    frameworkFrame(state, [`components: ${state.componentFiles}`]),
};
