#!/usr/bin/env bun
import { createProgram } from "./cli";
import { run } from "./run";

await createProgram(run).parseAsync();
