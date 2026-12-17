// The final exit gate: pickle builds pickle. See docs/self-hosting.md for the check and the ladder.
// Each rung is a todo until it passes, so every test run shows how far self-hosting has come.
import { test } from 'bun:test';

test.todo('rung 1: pickle builds core/names from spec/pickle, and it passes the hand-written tests and agrees with them on random input');
test.todo('rung 2: pickle builds core/json, result, reply and the gate-report decoders');
test.todo('rung 3: pickle builds core/shape, spec, config, ruletree, plan, prompts and the templates');
test.todo('rung 4: pickle builds compiler and cli, over its adapters as a profile');
test.todo('rung 5: fixed point — rebuilt pickle reproduces the committed modules byte for byte and builds the pilot identically');
