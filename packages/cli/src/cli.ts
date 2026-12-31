#!/usr/bin/env node
import { main } from "./main.js";

process.exitCode = await main(process.argv.slice(2), { cwd: process.cwd(), env: process.env, out: (t) => console.log(t) });
