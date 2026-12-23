import assert from "node:assert/strict";
import {wakeCommand} from "../output/frontend/src/lib/astralWake.ts";
for (const word of ["Astral","Hey Astral","Hi, Astral","OKAY ASTRAL","ok astral"]) {
  assert.equal(wakeCommand(word+", play music"), "play music");
  assert.equal(wakeCommand(word), null);
}
for (const other of ["ultron","altron","my astral","astralize","astrally","heyastral","jarvis",""]) {
  assert.equal(wakeCommand(other+" play"),null);
}
console.log("HUD wake tests passed");
