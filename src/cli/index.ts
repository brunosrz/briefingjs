#!/usr/bin/env node
import { writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { loadOrDiscover } from "../detect/detect.ts";
const root = process.cwd();
const config = loadOrDiscover(root);
const file = join(root, "briefingjs.json");
if (!existsSync(file)) writeFileSync(file, JSON.stringify(config, null, 2) + "\n");
console.log(JSON.stringify(config, null, 2));
