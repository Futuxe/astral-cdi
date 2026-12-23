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
import {shortAnswer} from "../output/frontend/src/lib/astralWake.ts";
assert.equal(shortAnswer("yes", 12, 1), "yes");
assert.equal(shortAnswer("No!", 12, 1), "no");
assert.equal(shortAnswer("YES, please", 12, 11), "yes");
assert.equal(shortAnswer("yes", 12, 12), null);
assert.equal(shortAnswer("yes", 0, 0), null);
assert.equal(shortAnswer("yes and open music", 12, 8), null);
console.log("HUD confirmation tests passed");
