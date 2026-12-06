import assert from 'node:assert/strict';
import {test} from 'node:test';

import {firingJets, rcsNozzles, shipMesh} from './shipgen.js';

test('RCS jets fire the way the command pushes', async (t) => {
    const cases = [
        ['nothing asked', {torque: [0, 0, 0], translate: [0, 0, 0]}, () => true, 0],
        ['forward: aft-facing nozzles', {torque: [0, 0, 0], translate: [0, 0, 1]}, (/** @type {any} */ j) => j.exhaust[2] < -0.9, 8],
        [
            'left (+x): nozzles exhausting to -x',
            {torque: [0, 0, 0], translate: [1, 0, 0]},
            (/** @type {any} */ j) => j.exhaust[0] < -0.5,
            6,
        ],
    ];
    for (const [name, firing, check, count] of cases) {
        await t.test(String(name), () => {
            const jets = firingJets('torch', /** @type {any} */ (firing));
            assert.equal(jets.length, count, JSON.stringify(jets.map((j) => j.exhaust)));
            assert.ok(jets.every(/** @type {any} */ (check)));
        });
    }
    await t.test('a turn about z fires nozzles whose moment is about +z', () => {
        const jets = firingJets('tug', {torque: [0, 0, 1], translate: [0, 0, 0]});
        assert.ok(jets.length > 0);
        for (const j of jets) {
            const push = j.exhaust.map((x) => -x);
            const p = j.position;
            assert.ok(p[0] * push[1] - p[1] * push[0] > 0, 'turns the right way');
        }
    });
});

test('hulls are whole: every index in range, normals unit length', () => {
    for (const id of /** @type {const} */ (['tug', 'hauler', 'torch'])) {
        const mesh = shipMesh(id, ['pods', 'radiators', 'tanks']);
        const vertices = mesh.positions.length / 3;
        assert.ok(
            mesh.indices.every((i) => i < vertices),
            id,
        );
        for (let v = 0; v < vertices; v++) {
            const l = Math.hypot(mesh.normals[3 * v], mesh.normals[3 * v + 1], mesh.normals[3 * v + 2]);
            assert.ok(Math.abs(l - 1) < 1e-3, `${id} normal ${v} has length ${l}`);
        }
        assert.equal(rcsNozzles(id).length, 32);
    }
});
