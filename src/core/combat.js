// Ship-to-ship combat as it would happen in space (docs/combat.md): raiders found far off by their drives, missiles
// that are small spacecraft with limited Δv, coilgun slugs that take seconds to arrive, defence guns at short range,
// and damage that breaks systems. Everything in a fight is flown in the player's free-fall frame: positions and
// velocities relative to the player, moved only by thrust.
//
// Bend: the tide across the combat bubble is left out (under 1e-5 m/s² over 200,000 km at 1 AU).

import {SHIP_CLASSES, WEAPONS} from './drives.js';
import {rotate} from './math/quat.js';
import {random} from './rng.js';
import {thrustAcceleration} from './ship.js';
import {STATIONS, stationState} from './stations.js';
import {AU, G0, SECONDS_PER_DAY} from './units.js';

/**
 * @typedef {import('../types.js').Game} Game
 * @typedef {import('../types.js').Vec3} Vec3
 * @typedef {import('../types.js').Raider} Raider
 * @typedef {import('../types.js').Missile} Missile
 * @typedef {import('../types.js').Slug} Slug
 * @typedef {import('../types.js').Combat} Combat
 */

/** Missiles: thrust, Δv, how close counts as a hit, and the navigation constant. */
const MISSILE_ACCEL = 15 * G0;
const MISSILE_DELTA_V = 12_000;
const MISSILE_HIT = 30;
/** Missiles close at this speed on their target, and correct velocity errors over this time, s. */
const MISSILE_CRUISE = 7_000;
const MISSILE_RESPONSE = 0.5;
/** In the last seconds a missile homes by proportional navigation with this constant. */
const TERMINAL_HOMING = 10;
const NAVIGATION = 4;
/** Coilgun: muzzle speed, time between shots, waste heat a shot, slug mass. */
const SLUG_SPEED = 20_000;
const COILGUN_RELOAD = 4;
const SLUG_MASS = 2;
const COILGUN_HEAT = 50e6;
/** Defence guns: range, kill chance a second per turret at 2 km/s closing, rounds a second while firing. */
const PD_RANGE = 5_000;
const PD_KILL = 0.6;
const PD_RATE = 50;
/** The combat bubble's radius, and the substep of a fight, s. */
const BUBBLE = 2e8;
const SUBSTEP = 0.25;

/** Raiders: where and how often they appear, how they fly and what they carry. */
const RAIDER_MIN_SUN = 1.6 * AU;
const STATION_SAFETY = 2e9;
const ENCOUNTERS_PER_DAY = 0.1;
const RAIDER_ACCEL = 2 * G0;
const RAIDER_DELTA_V = 40_000;
const RAIDER_HOLD = 20_000;
const RAIDER_GUN_RANGE = 300_000;
const RAIDER_MISSILE_RANGE = 3_000_000;
const RAIDER_MISSILE_INTERVAL = 20;
const RAIDER_LENGTH = 50;
const HAIL_TIME = 120;
/** Bounty and points for a raider that surrenders or is destroyed. */
export const BOUNTY = 400_000;
export const BOUNTY_POINTS = 120;

/**
 * No fight yet, the first chance of one a day from now.
 * @param {number} time
 * @returns {Combat}
 */
export function createCombat(time) {
    return {raider: null, missiles: [], slugs: [], flashes: [], next: time + SECONDS_PER_DAY, cooldown: 0};
}

/**
 * Advances everything in a fight by dt, s: raider decisions, missiles, slugs, defence fire and damage. Also rolls for
 * new encounters. Returns the waste heat the player's weapons made this step, J.
 * @param {Game} game
 * @param {number} dt
 */
export function stepCombat(game, dt) {
    const combat = game.combat;
    const ship = game.ship;
    combat.flashes = combat.flashes.map((f) => ({...f, age: f.age + dt})).filter((f) => f.age < 3);
    combat.cooldown = Math.max(0, combat.cooldown - dt);
    if (ship.crashed || ship.docked !== null || ship.landed) {
        return 0;
    }
    maybeEncounter(game);
    if (!combat.raider && combat.missiles.length === 0 && combat.slugs.length === 0) {
        return 0;
    }
    // The player's own thrust shifts everything else in the player's frame.
    const nose = rotate([0, 0, 0], ship.attitude, [0, 0, 1]);
    const push = nose.map((x) => x * thrustAcceleration(ship));
    const steps = Math.min(400, Math.ceil(dt / SUBSTEP));
    const h = dt / steps;
    for (let s = 0; s < steps; s++) {
        stepRaider(game, h, push);
        stepMissiles(game, h, push);
        stepSlugs(game, h, push);
        defenceFire(game, h);
    }
    if (combat.raider && Math.hypot(...combat.raider.position) > BUBBLE) {
        game.events.push(
            combat.raider.stance === 'surrendered' ? 'The disabled raider is left behind' : 'The raider is out of sensor range',
        );
        combat.raider = null;
        if (game.target?.kind === 'raider') {
            game.target = null;
        }
    }
    return 0;
}

/**
 * The player fires a missile at the raider. Returns a message.
 * @param {Game} game
 */
export function fireMissile(game) {
    const combat = game.combat;
    const ship = game.ship;
    if (!combat.raider || combat.raider.stance === 'destroyed') {
        return 'No hostile to fire at';
    }
    if (ship.weapons.missiles <= 0) {
        return 'No missiles left';
    }
    ship.weapons.missiles--;
    const away = unit(combat.raider.position);
    combat.missiles.push({
        owner: 'player',
        position: away.map((x) => x * (ship.length / 2 + 5)),
        velocity: away.map((x) => x * 20),
        deltaV: MISSILE_DELTA_V,
    });
    return `Missile away: ${ship.weapons.missiles} left`;
}

/**
 * The player fires the coilgun along the nose. Returns a message, and the shot's waste heat goes to the hull.
 * @param {Game} game
 */
export function fireCoilgun(game) {
    const combat = game.combat;
    const ship = game.ship;
    if (ship.weapons.slugs <= 0) {
        return ship.weapons.slugs === 0 && WEAPONS[ship.classId].slugs === 0 && !ship.upgrades.includes('coilgun')
            ? 'No coilgun fitted'
            : 'Coilgun empty';
    }
    if (combat.cooldown > 0) {
        return `Coilgun charging: ${combat.cooldown.toFixed(1)} s`;
    }
    ship.weapons.slugs--;
    combat.cooldown = COILGUN_RELOAD;
    const nose = rotate([0, 0, 0], ship.attitude, [0, 0, 1]);
    combat.slugs.push({
        owner: 'player',
        position: nose.map((x) => x * (ship.length / 2 + 1)),
        velocity: nose.map((x) => x * SLUG_SPEED),
        age: 0,
    });
    // Recoil: the slug's momentum, taken back by the ship.
    const mass = ship.dryMass + ship.reactionMass + ship.fusionFuel + ship.rcsGas + ship.cargoMass + ship.towMass;
    for (let k = 0; k < 3; k++) {
        ship.velocity[k] -= (nose[k] * SLUG_MASS * SLUG_SPEED) / mass;
    }
    ship.hullTemperature += COILGUN_HEAT / (mass * 500);
    return `Coilgun: ${ship.weapons.slugs} slugs left`;
}

/**
 * Where to aim the coilgun to hit the raider: the lead point, relative to the player, or null with no raider.
 * @param {Game} game
 * @returns {Vec3 | null}
 */
export function leadPoint(game) {
    const raider = game.combat.raider;
    if (!raider) {
        return null;
    }
    // Solve |p + v t| = s t for the slug's flight time t, with the raider coasting.
    const p = raider.position;
    const v = raider.velocity;
    const a = v[0] * v[0] + v[1] * v[1] + v[2] * v[2] - SLUG_SPEED * SLUG_SPEED;
    const b = 2 * (p[0] * v[0] + p[1] * v[1] + p[2] * v[2]);
    const c = p[0] * p[0] + p[1] * p[1] + p[2] * p[2];
    const disc = b * b - 4 * a * c;
    const t = disc >= 0 ? (-b - Math.sqrt(disc)) / (2 * a) : 0;
    const time = t > 0 ? t : (-b + Math.sqrt(Math.max(0, disc))) / (2 * a);
    return p.map((x, k) => x + v[k] * Math.max(0, time));
}

/**
 * Answers a raider's hail: 1 comply (jettison the hold), 2 pay a fifth of the credits, 3 refuse. Returns a message.
 * @param {Game} game
 * @param {number} digit
 */
export function answerHail(game, digit) {
    const raider = game.combat.raider;
    if (raider?.stance !== 'hail') {
        return null;
    }
    const ship = game.ship;
    const career = game.career;
    if (digit === 1) {
        for (const ore of /** @type {const} */ (['water', 'nickel-iron', 'pgm'])) {
            ship.cargo[ore] = 0;
        }
        ship.cargoMass = ship.cargo.freight;
        raider.stance = 'leaving';
        return 'Hold jettisoned. The raider takes it and leaves';
    }
    if (digit === 2) {
        const fee = Math.floor(career.credits / 5);
        career.credits -= fee;
        raider.stance = 'leaving';
        return `Paid ${fee.toLocaleString('en-US')} cr. The raider leaves`;
    }
    if (digit === 3) {
        raider.stance = 'hostile';
        return 'Refused. The raider is arming';
    }
    return null;
}

/**
 * Starts an encounter when the dice say so, far from help: in a career, past Mars, well away from any station.
 * @param {Game} game
 */
function maybeEncounter(game) {
    const combat = game.combat;
    if (game.career.mode !== 'career' || combat.raider || game.time < combat.next) {
        return;
    }
    combat.next = game.time + SECONDS_PER_DAY;
    const ship = game.ship;
    if (Math.hypot(...ship.position) < RAIDER_MIN_SUN || nearStation(game) || random(game) >= ENCOUNTERS_PER_DAY) {
        return;
    }
    spawnRaider(game, 40_000_000 + random(game) * 40_000_000);
}

/**
 * Puts a raider at distance, m, in a random direction, at rest relative to the player, its drive lit.
 * @param {Game} game
 * @param {number} distance
 */
export function spawnRaider(game, distance) {
    const z = random(game) * 2 - 1;
    const phi = random(game) * Math.PI * 2;
    const r = Math.sqrt(1 - z * z);
    const dir = [r * Math.cos(phi), r * Math.sin(phi), z];
    game.combat.raider = {
        position: dir.map((x) => x * distance),
        velocity: [0, 0, 0],
        heading: dir.map((x) => -x),
        throttle: 1,
        deltaV: RAIDER_DELTA_V,
        stance: 'approach',
        hull: 1,
        drive: 1,
        missiles: 6,
        slugs: 40,
        cooldown: 0,
        launch: 0,
        hailed: 0,
    };
    game.events.push(
        `Contact: a drive lit ${(distance / 1000).toLocaleString('en-US', {maximumFractionDigits: 0})} km out, turning toward you`,
    );
}

/**
 * The raider's choices and motion for a substep.
 * @param {Game} game
 * @param {number} h
 * @param {Vec3} push the player's own thrust acceleration
 */
function stepRaider(game, h, push) {
    const raider = game.combat.raider;
    if (!raider) {
        return;
    }
    const range = Math.hypot(...raider.position);
    const toward = raider.position.map((x) => -x / (range || 1));
    let thrust = [0, 0, 0];
    raider.cooldown = Math.max(0, raider.cooldown - h);
    raider.launch = Math.max(0, raider.launch - h);
    const canFly = raider.drive > 0 && raider.deltaV > 0;
    if (raider.stance === 'approach' || raider.stance === 'hostile') {
        if (raider.stance === 'hostile' && (raider.deltaV < 0.3 * RAIDER_DELTA_V || nearStation(game))) {
            raider.stance = 'broken';
            game.events.push('The raider breaks off');
        }
    }
    if (raider.stance === 'approach' || raider.stance === 'hostile') {
        // Close to a standoff and match velocity: the velocity to be gained points at the standoff point.
        const standoff = raider.stance === 'approach' ? RAIDER_HOLD : RAIDER_GUN_RANGE * 0.8;
        const gap = range - standoff;
        // Never faster than it can still stop with what Δv it has above its reserve.
        const cap = Math.max(200, (raider.deltaV - 0.3 * RAIDER_DELTA_V) / 2);
        const pace = Math.min(cap, Math.sqrt(2 * RAIDER_ACCEL * 0.8 * Math.abs(gap)));
        const want = toward.map((x) => x * Math.sign(gap) * pace);
        const error = want.map((x, k) => x - raider.velocity[k]);
        const size = Math.hypot(...error);
        if (canFly && size > 1) {
            thrust = error.map((x) => (x / size) * Math.min(RAIDER_ACCEL, size / 5));
            raider.heading = unit(error);
        }
        if (raider.stance === 'approach' && range < RAIDER_HOLD * 1.25 && Math.hypot(...raider.velocity) < 50) {
            raider.stance = 'hail';
            raider.hailed = HAIL_TIME;
            game.overlay = 'hail';
            game.events.push('Hail: "Cut your drive and hand over your cargo."');
        }
        if (raider.stance === 'hostile') {
            fireAtPlayer(game, raider, range);
        }
    } else if (raider.stance === 'hail') {
        raider.hailed -= h;
        raider.heading = toward;
        // Burning away, or no answer, is a refusal.
        if (game.ship.throttle > 0 || raider.hailed <= 0) {
            raider.stance = 'hostile';
            game.overlay = game.overlay === 'hail' ? null : game.overlay;
            game.events.push('No answer: the raider is attacking');
        }
    } else if (raider.stance === 'leaving' || raider.stance === 'broken') {
        if (canFly) {
            thrust = toward.map((x) => -x * RAIDER_ACCEL);
            raider.heading = thrust.map((x) => x / RAIDER_ACCEL);
        }
    }
    raider.throttle = Math.hypot(...thrust) / RAIDER_ACCEL;
    raider.deltaV = Math.max(0, raider.deltaV - Math.hypot(...thrust) * h);
    for (let k = 0; k < 3; k++) {
        raider.velocity[k] += (thrust[k] - push[k]) * h;
        raider.position[k] += raider.velocity[k] * h;
    }
}

/**
 * A hostile raider's guns: missiles inside RAIDER_MISSILE_RANGE, the coilgun with lead inside RAIDER_GUN_RANGE.
 * @param {Game} game
 * @param {Raider} raider
 * @param {number} range
 */
function fireAtPlayer(game, raider, range) {
    const combat = game.combat;
    if (range < RAIDER_MISSILE_RANGE && raider.missiles > 0 && raider.launch <= 0) {
        raider.missiles--;
        raider.launch = RAIDER_MISSILE_INTERVAL;
        const out = unit(raider.position.map((x) => -x));
        combat.missiles.push({
            owner: 'raider',
            position: raider.position.map((x, k) => x + out[k] * 30),
            velocity: raider.velocity.map((x, k) => x + out[k] * 20),
            deltaV: MISSILE_DELTA_V,
        });
        game.events.push('Missile launch from the raider');
    }
    if (range < RAIDER_GUN_RANGE && raider.slugs > 0 && raider.cooldown <= 0) {
        // Aim at where the player will be, assuming the player keeps the same velocity relative to the raider.
        const rel = raider.position.map((x) => -x);
        const v = raider.velocity.map((x) => -x);
        const a = v[0] * v[0] + v[1] * v[1] + v[2] * v[2] - SLUG_SPEED * SLUG_SPEED;
        const b = 2 * (rel[0] * v[0] + rel[1] * v[1] + rel[2] * v[2]);
        const c = rel[0] * rel[0] + rel[1] * rel[1] + rel[2] * rel[2];
        const t = (-b - Math.sqrt(Math.max(0, b * b - 4 * a * c))) / (2 * a);
        const aim = unit(rel.map((x, k) => x + v[k] * Math.max(0, t)));
        raider.slugs--;
        raider.cooldown = COILGUN_RELOAD;
        raider.heading = aim;
        combat.slugs.push({
            owner: 'raider',
            position: raider.position.map((x, k) => x + aim[k] * (RAIDER_LENGTH / 2 + 1)),
            velocity: raider.velocity.map((x, k) => x + aim[k] * SLUG_SPEED),
            age: 0,
        });
    }
}

/**
 * Missiles for a substep: zero-effort-miss proportional navigation, any thrust to spare spent closing, until their
 * Δv runs out; then they coast harmlessly. A missile within MISSILE_HIT of its target detonates.
 * @param {Game} game
 * @param {number} h
 * @param {Vec3} push
 */
function stepMissiles(game, h, push) {
    const combat = game.combat;
    const raider = combat.raider;
    const keep = [];
    for (const missile of combat.missiles) {
        const target = missile.owner === 'player' ? raider : null;
        if (missile.owner === 'player' && (!raider || raider.stance === 'destroyed')) {
            continue;
        }
        const tp = target ? target.position : [0, 0, 0];
        const tv = target ? target.velocity : [0, 0, 0];
        const r = tp.map((x, k) => x - missile.position[k]);
        const v = tv.map((x, k) => x - missile.velocity[k]);
        const d = Math.hypot(...r);
        let thrust = [0, 0, 0];
        if (missile.deltaV > 0 && d > 0) {
            // Lead pursuit: the velocity wanted closes at CRUISE on where the target will be, plus the target's own
            // velocity. Thrust only makes up the difference, so Δv is kept for the corrections near the end.
            const go = d / MISSILE_CRUISE;
            const aim = unit(tp.map((x, k) => x + tv[k] * go - missile.position[k]));
            const error = aim.map((x, k) => x * MISSILE_CRUISE + tv[k] - missile.velocity[k]);
            const size = Math.hypot(...error);
            thrust = size > 0 ? error.map((x) => (x / size) * Math.min(MISSILE_ACCEL, size / MISSILE_RESPONSE)) : thrust;
            // Terminal homing: in the last seconds, cancel the sideways miss with zero-effort-miss proportional
            // navigation, a = N·ZEM⊥ / t_go².
            const closing = -(r[0] * v[0] + r[1] * v[1] + r[2] * v[2]) / d;
            const left = d / Math.max(closing, 100);
            if (closing > 0 && left < TERMINAL_HOMING) {
                const zem = r.map((x, k) => x + v[k] * left);
                const along = (zem[0] * r[0] + zem[1] * r[1] + zem[2] * r[2]) / d;
                const command = zem.map((x, k) => ((x - (along * r[k]) / d) * NAVIGATION) / (left * left));
                const c = Math.hypot(...command);
                thrust = c > MISSILE_ACCEL ? command.map((x) => (x / c) * MISSILE_ACCEL) : command;
            }
        }
        const used = Math.hypot(...thrust) * h;
        missile.deltaV = Math.max(0, missile.deltaV - used);
        const before = [...missile.position];
        for (let k = 0; k < 3; k++) {
            missile.velocity[k] += (thrust[k] - push[k]) * h;
            missile.position[k] += missile.velocity[k] * h;
        }
        // Closest approach to the target during the substep, both moving in straight lines.
        const miss = sweptMiss(
            before,
            missile.position,
            tp,
            tp.map((x, k) => x + tv[k] * h),
        );
        if (miss < MISSILE_HIT) {
            combat.flashes.push({position: [...missile.position], age: 0, size: 60});
            if (target) {
                hitRaider(game, 'missile', missile.position);
            } else {
                hitPlayer(game, 'missile', missile.position);
            }
            continue;
        }
        if (Math.hypot(...missile.position) < BUBBLE) {
            keep.push(missile);
        }
    }
    combat.missiles = keep;
}

/**
 * Slugs for a substep: ballistic, hitting a ship whose hull their path crosses.
 * @param {Game} game
 * @param {number} h
 * @param {Vec3} push
 */
function stepSlugs(game, h, push) {
    const combat = game.combat;
    const raider = combat.raider;
    const keep = [];
    for (const slug of combat.slugs) {
        const before = [...slug.position];
        for (let k = 0; k < 3; k++) {
            slug.velocity[k] -= push[k] * h;
            slug.position[k] += slug.velocity[k] * h;
        }
        slug.age += h;
        if (slug.owner === 'player' && raider && raider.stance !== 'destroyed') {
            const after = raider.position;
            const was = raider.position.map((x, k) => x - raider.velocity[k] * h);
            if (sweptMiss(before, slug.position, was, after) < RAIDER_LENGTH / 2) {
                combat.flashes.push({position: [...raider.position], age: 0, size: 15});
                hitRaider(game, 'slug', slug.position);
                continue;
            }
        }
        if (slug.owner === 'raider') {
            const ship = game.ship;
            if (sweptMiss(before, slug.position, [0, 0, 0], [0, 0, 0]) < ship.length / 2) {
                // A closer look: the point on the hull's axis nearest the path, and the path's distance from it.
                const nose = rotate([0, 0, 0], ship.attitude, [0, 0, 1]);
                const z = closestOnAxis(before, slug.position, nose, ship.length / 2);
                if (z.distance < SHIP_CLASSES[ship.classId].radius * 1.3) {
                    combat.flashes.push({position: nose.map((x) => x * z.along), age: 0, size: 12});
                    hitPlayer(
                        game,
                        'slug',
                        nose.map((x) => x * z.along),
                    );
                    continue;
                }
            }
        }
        if (slug.age < 200 && Math.hypot(...slug.position) < BUBBLE) {
            keep.push(slug);
        }
    }
    combat.slugs = keep;
}

/**
 * Defence guns on both sides shoot at missiles coming for them, inside PD_RANGE.
 * @param {Game} game
 * @param {number} h
 */
function defenceFire(game, h) {
    const combat = game.combat;
    const ship = game.ship;
    const raider = combat.raider;
    const turrets = ship.condition.hull > 0 ? WEAPONS[ship.classId].turrets : 0;
    combat.missiles = combat.missiles.filter((missile) => {
        const defender =
            missile.owner === 'raider'
                ? {p: [0, 0, 0], v: [0, 0, 0], turrets}
                : raider && {
                      p: raider.position,
                      v: raider.velocity,
                      turrets: raider.hull > 0 && raider.stance !== 'surrendered' && raider.stance !== 'destroyed' ? 2 : 0,
                  };
        if (!defender || defender.turrets === 0) {
            return true;
        }
        const r = missile.position.map((x, k) => x - defender.p[k]);
        const d = Math.hypot(...r);
        if (d > PD_RANGE) {
            return true;
        }
        if (missile.owner === 'raider') {
            if (ship.weapons.rounds <= 0) {
                return true;
            }
            ship.weapons.rounds = Math.max(0, ship.weapons.rounds - PD_RATE * defender.turrets * h);
        }
        const closing = Math.max(
            1,
            -(
                r[0] * (missile.velocity[0] - defender.v[0]) +
                r[1] * (missile.velocity[1] - defender.v[1]) +
                r[2] * (missile.velocity[2] - defender.v[2])
            ) / d,
        );
        const kill = 1 - (1 - PD_KILL * Math.min(1, 2000 / closing)) ** (defender.turrets * h);
        if (random(game) < kill) {
            combat.flashes.push({position: [...missile.position], age: 0, size: 25});
            game.events.push(missile.owner === 'raider' ? 'Defence guns: missile down' : 'Your missile was shot down');
            return false;
        }
        return true;
    });
}

/**
 * Breaks the player's systems by where a shot landed along the hull (docs/combat.md).
 * @param {Game} game
 * @param {'slug' | 'missile'} weapon
 * @param {Vec3} at where, relative to the ship's centre
 */
function hitPlayer(game, weapon, at) {
    const ship = game.ship;
    const nose = rotate([0, 0, 0], ship.attitude, [0, 0, 1]);
    const z = (at[0] * nose[0] + at[1] * nose[1] + at[2] * nose[2]) / (ship.length / 2);
    const heavy = weapon === 'missile';
    const c = ship.condition;
    if (z < -1 / 3) {
        c.drive = Math.max(0, c.drive - (heavy ? 0.6 : 0.35));
        if (heavy) {
            c.radiators = Math.max(0, c.radiators - 0.3);
        }
    } else if (z < 1 / 3) {
        c.radiators = Math.max(0, c.radiators - (heavy ? 0.5 : 0.3));
        ship.reactionMass *= heavy ? 0.75 : 0.9;
        if (heavy) {
            c.hull = Math.max(0, c.hull - 0.2);
        }
    } else {
        c.hull = Math.max(0, c.hull - (heavy ? 0.5 : 0.3));
        ship.lifeSupport *= heavy ? 0.6 : 0.8;
    }
    game.events.push(weapon === 'missile' ? 'Missile hit!' : 'Slug hit on the hull');
    if (c.hull <= 0 && !ship.crashed) {
        ship.crashed = 'Destroyed by a raider';
    }
}

/**
 * Damage to the raider; it surrenders when its drive is gone or its hull is under 30%, and is destroyed at 0.
 * @param {Game} game
 * @param {'slug' | 'missile'} weapon
 * @param {Vec3} at
 */
function hitRaider(game, weapon, at) {
    const raider = game.combat.raider;
    if (!raider) {
        return;
    }
    const heavy = weapon === 'missile';
    const z =
        ((at[0] - raider.position[0]) * raider.heading[0] +
            (at[1] - raider.position[1]) * raider.heading[1] +
            (at[2] - raider.position[2]) * raider.heading[2]) /
        (RAIDER_LENGTH / 2);
    if (z < -1 / 3) {
        raider.drive = Math.max(0, raider.drive - (heavy ? 0.6 : 0.35));
    } else {
        raider.hull = Math.max(0, raider.hull - (heavy ? 0.5 : 0.3));
    }
    game.events.push(heavy ? 'Your missile hit the raider' : 'Slug hit on the raider');
    if (raider.hull <= 0 && raider.stance !== 'destroyed') {
        raider.stance = 'destroyed';
        game.combat.flashes.push({position: [...raider.position], age: 0, size: 200});
        payBounty(game, 'Raider destroyed');
        // Nothing is left to target or fight; the flash marks where it was.
        game.combat.raider = null;
        if (game.target?.kind === 'raider') {
            game.target = null;
        }
    } else if ((raider.drive <= 0 || raider.hull < 0.3) && raider.stance !== 'surrendered' && raider.stance !== 'destroyed') {
        raider.stance = 'surrendered';
        payBounty(game, 'The raider surrenders');
    }
}

/**
 * @param {Game} game
 * @param {string} what
 */
function payBounty(game, what) {
    if (game.career.mode !== 'career') {
        return;
    }
    game.career.credits += BOUNTY;
    game.career.points += BOUNTY_POINTS;
    game.events.push(`${what}: bounty ${BOUNTY.toLocaleString('en-US')} cr, +${BOUNTY_POINTS} points`);
}

/**
 * Whether the ship is within reach of a station's protection.
 * @param {Game} game
 */
function nearStation(game) {
    const p = [0, 0, 0];
    return STATIONS.some((s) => {
        stationState(game.bodies, game.states, s, game.time, p, [0, 0, 0]);
        return Math.hypot(...p.map((x, k) => x - game.ship.position[k])) < STATION_SAFETY;
    });
}

/**
 * The closest two straight-line paths come over a step: a from a0 to a1, b from b0 to b1.
 * @param {number[]} a0
 * @param {number[]} a1
 * @param {number[]} b0
 * @param {number[]} b1
 */
export function sweptMiss(a0, a1, b0, b1) {
    const r = a0.map((x, k) => x - b0[k]);
    const v = a1.map((x, k) => x - a0[k] - (b1[k] - b0[k]));
    const vv = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
    const t = vv > 0 ? Math.max(0, Math.min(1, -(r[0] * v[0] + r[1] * v[1] + r[2] * v[2]) / vv)) : 0;
    return Math.hypot(r[0] + v[0] * t, r[1] + v[1] * t, r[2] + v[2] * t);
}

/**
 * Where a path from p0 to p1 passes nearest a hull's axis (through the origin along unit axis, half-length l): the
 * position along the axis and the path's distance from it there.
 * @param {number[]} p0
 * @param {number[]} p1
 * @param {number[]} axis
 * @param {number} l
 */
function closestOnAxis(p0, p1, axis, l) {
    // Closest points between segment p0–p1 and the axis segment from -l to +l (Ericson, Real-Time Collision
    // Detection, 5.1.9), clamped to both segments.
    const d1 = p1.map((x, k) => x - p0[k]);
    const q0 = axis.map((x) => -x * l);
    const d2 = axis.map((x) => x * 2 * l);
    const r = p0.map((x, k) => x - q0[k]);
    const dot = (/** @type {number[]} */ a, /** @type {number[]} */ b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const a = dot(d1, d1);
    const e = dot(d2, d2);
    const f = dot(d2, r);
    const c = dot(d1, r);
    const b = dot(d1, d2);
    const denom = a * e - b * b;
    let sParam = denom > 1e-12 ? Math.max(0, Math.min(1, (b * f - c * e) / denom)) : 0;
    let t = (b * sParam + f) / e;
    if (t < 0) {
        t = 0;
        sParam = Math.max(0, Math.min(1, -c / a));
    } else if (t > 1) {
        t = 1;
        sParam = Math.max(0, Math.min(1, (b - c) / a));
    }
    const onPath = p0.map((x, k) => x + d1[k] * sParam);
    const onAxis = q0.map((x, k) => x + d2[k] * t);
    return {along: -l + 2 * l * t, distance: Math.hypot(...onPath.map((x, k) => x - onAxis[k]))};
}

/** @param {number[]} v */
function unit(v) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return v.map((x) => x / l);
}
