import assert from "node:assert/strict"
import { editor, sizePath, terminal, welcomePath } from "./editor.mjs"

const edits = new Map()
const updates = []
const apply = (size, valid) => updates.push([size, valid])
const { fs, close } = editor(edits, apply)
console.log(terminal(fs, "ls /"))
assert.equal(terminal(fs, "write /notes/new.txt pencil draft"), "saved")
assert.equal(fs.read("/notes/new.txt"), "pencil draft")
fs.write(welcomePath, "working copy")
assert.equal(terminal(fs, "cat " + welcomePath), "working copy")
terminal(fs, "write " + sizePath + " 23")
assert.deepEqual(updates.at(-1), [23, true])
terminal(fs, "write " + sizePath + " {")
assert.deepEqual(updates.at(-1), [18, false])
close()
fs.rm(welcomePath)
assert.equal(updates.length, 3)

const next = editor(edits, apply)
assert.deepEqual(updates.at(-1), [18, false])
assert.equal(terminal(next.fs, "cat " + welcomePath), "(missing)")
assert.equal(terminal(next.fs, "reset " + welcomePath), "reset")
assert.match(next.fs.read(welcomePath), /^Welcome/)
next.fs.reset(sizePath)
assert.deepEqual(updates.at(-1), [18, true])
next.close()
console.log("Reopened, restored the note and recovered the setting.")
