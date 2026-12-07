# Combat, rivals and traffic

Space is shared. Other ships work the same lanes, rival companies compete for the same contracts, and raiders prey on slow, loaded haulers far from help. This document covers what they do and how a fight between ships plays out under the game's real physics. It applies to careers. Exploration stays peaceful: traffic only, with no rivals and no raiders.

## How space combat differs

| On Earth                         | In space                                                                                                                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Terrain to hide behind           | Nowhere to hide. A lit drive is visible across the solar system, and a coasting hull still glows at about 300 K against a 3 K sky.                                             |
| Shots arrive almost at once      | Shots take minutes. A 20 km/s slug needs 50 s to cross 1,000 km. A ship accelerating at 0.3 g moves 3.7 km sideways in that time, so long shots miss anything that manoeuvres. |
| Friction stops you               | Nothing stops you but your own drive. Breaking off a fight costs as much Δv as starting it, and the loser is often the one who runs dry.                                       |
| Armour soaks damage              | Hits break systems: the drive, the RCS, radiators, tanks, the hull and the crew. Heat matters, because a ship that cannot shed heat cooks.                                     |
| Missiles are fast and expendable | Missiles are small spacecraft: high thrust but limited Δv. A ship can outrun one, make it burn dry chasing, or shoot it down at close range.                                   |

These shape the game:

1. Encounters start far apart and slowly. A raider shows up as a drive plume tens of thousands of kilometres away, turning toward you. You have minutes to hours to act.
2. Running is a real choice. Your acceleration, your Δv and the distance to the nearest station decide whether you can get away.
3. Fights end at short range. Guns hit at hundreds of kilometres, defence fire at a few kilometres, and missiles are what cover the gap.
4. There is no health bar. Ships fail system by system, as they do everywhere else in the game.

## Sensors

| Contact                    | Detected out to              | Why                                 |
| -------------------------- | ---------------------------- | ----------------------------------- |
| A ship with its drive lit  | Anywhere in the solar system | Jet power of megawatts to terawatts |
| A coasting ship            | 50,000 km                    | Thermal glow of a warm hull         |
| A missile under thrust     | 20,000 km                    | A small, hot drive                  |
| A coasting missile or slug | 2,000 km                     | Close-in radar                      |

Contacts appear in a SENSORS panel with range, closing speed and threat, and as markers on screen and on the map.

## The combat bubble

Within 200,000 km of the player, other ships, missiles and slugs are flown in the player's local free-fall frame: positions relative to the player, moved by their own thrust.

Bend: the difference in gravity across the bubble (the tide) is left out. At 1 AU it is under 1e-5 m/s² over 200,000 km, against accelerations of 1 to 20 m/s². Near a planet the tide is larger, but fights are kept away from planets by the encounter rules.

## Weapons

| Weapon       | What it is                                                                                                                                        | Numbers                                                                                                                   |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Defence guns | Two turrets of rapid-firing cannon (one on the tug), automatic. They fire at missiles inside 5 km.                                                | Kill chance 60% a second per turret against a missile closing at 2 km/s, falling as 2 km/s ÷ closing speed. 6,000 rounds. |
| Missiles     | Guided, 400 kg, a solid drive at 15 g with 12 km/s of Δv, proportional navigation (N = 4). They hit inside 30 m and burn out to drift harmlessly. | Torch 8, tug 2, clipper 2, freighter and pulse none.                                                                      |
| Coilgun      | A spinal mass driver firing 2 kg slugs at 20 km/s along the nose.                                                                                 | Every 4 s, 60 slugs; 50 MJ of waste heat a shot; recoil 40 kN·s. Torch only, or fitted as an upgrade.                     |

## Damage

- Where a hit lands: along the hull, weighted by the cross-section the shot sees.
- What it breaks:

    | Hull section                    | Slug                                      | Missile                                              |
    | ------------------------------- | ----------------------------------------- | ---------------------------------------------------- |
    | Aft third (drive)               | drive −35%                                | drive −60%, radiators −30%                           |
    | Middle third (tanks, radiators) | radiators −30%, 10% of reaction mass lost | radiators −50%, 25% of reaction mass lost, hull −20% |
    | Forward third (crew)            | hull −30%, life support −20%              | hull −50%, life support −40%                         |

- Losing the ship: a hull at 0% is lost, as in any other loss.
- Raiders take damage the same way. A raider whose drive is gone, or whose hull is under 30%, surrenders.
- Repairs: damage is repaired at stations like any other wear.

## Raiders

- Where:
    - Only in careers.
    - Only more than 2 million km from any station.
    - Only past Mars's orbit (1.6 AU and out), where help is far.
    - About one encounter in ten days of flying there.
- How:
    1. A raider (a fast corvette with a 2 g torch, two defence turrets, six missiles and a coilgun) lights its drive 40,000 to 80,000 km away and flies an intercept to stop 20 km off.
    2. It hails: cut your drive and give up your cargo.
    3. A screen offers three answers: comply (the hold is jettisoned and the raider leaves), pay 20% of your credits, or refuse.
- Fighting or fleeing:
    - Refusing, burning away or attacking starts the fight.
    - The raider launches missiles inside 3,000 km and closes to 300 km for its coilgun.
    - It breaks off if it cannot close (you are faster, or it is down to its last 30% of Δv), or if you come within 2 million km of a station.
    - A torch may burn near a raider that is approaching, hailing or attacking. One that has surrendered, broken off or is leaving is protected by the no-burn zone like any other ship ([physics.md](physics.md#the-torchs-no-burn-zone)).
- Rewards: a raider that surrenders or is destroyed earns a bounty of 400,000 cr and 120 points, and reputation with the nearest station.

## Rival companies

Three rival outfits work the same stations: Tarrant Deepworks, Oyelaran Bulk Haulage and Morrow-Vance Ore. They compete without shooting.

- Taking offers: each heard offer has a 10% chance a day of being taken by a rival, with a notice.
- Claim jumping: arriving at an extraction site, there is a 25% chance a rival ship is already there. Its rig has stripped the best ore, so the site's grade is cut by 30%.
- Market dumping: about once a fortnight, a rival sells a few hundred tonnes at a station, and its price drops by the glut rule ([career.md](career.md)).
- Sabotage:
    - Refuelling at a station where your reputation is below zero has a 10% chance of bad reaction mass: drive −15%.
    - A rescue call has a 15% chance of being a raider's trap. The disabled ship lights its drive as you close.

## Traffic

Ships are always around: berthed and holding at every station, and passing through the lanes between them.

- At each station: two berthed at the hub, two holding 5 to 20 km off, and one arriving or leaving under thrust.
- In the lanes: a dozen ships fly between stations on real transfer orbits, coasting with their drives lit at each end, and appear on the map with their paths.
- Look: the same three hull classes in each company's livery colour.
- Motion: worked out from the time alone, with nothing to integrate. Traffic does not interact and cannot be hit; only raiders fight.
- Torches in the traffic keep the no-burn rule: their drives stay dark within 1,000 km of a station, and the one arriving comes in on RCS ([physics.md](physics.md#the-torchs-no-burn-zone)).
    - Bend: lanes are straight lines in the Sun's frame and ignore gravity. Each lane keeps a fixed schedule from the stations' mean distances from the Sun, and the ship covers the current span along a brachistochrone profile.
- Markers: a ship with its drive lit is marked with a small diamond and its company's name wherever it is, as a real drive would be visible. Ships closer than 50 km are seen directly and left unmarked.

## In play

- Warp: a fight runs at 100x at most, 10x inside 5,000 km, and 10x while any missile is in flight.
- Keys:
    - J fires a missile at the raider. I fires the coilgun along the nose.
    - Tab targets the raider. 7 then holds the nose on the lead point, where a slug would meet the raider if it coasts.
    - A HUD ring marks the lead point.
- What the HUD shows:
    - a CONTACT panel: the raider's stance, range, closing speed and the damage it shows, missiles coming in with time to impact, and your missiles, slugs and defence rounds
    - the raider and its missiles in red, yours in amber
    - MISSILE INBOUND and UNDER ATTACK warnings
- Rearming: refuelling at a station also rearms, at 150,000 cr a missile, 2,000 cr a slug and 5 cr a defence round. Every class but the torch can have a coilgun fitted (6,000,000 cr, 60 slugs). In exploration, rearming is free like everything else.
- Encounters are not saved. A raider still about when the game saves is gone on reload.
- Looks:
    - the raider is drawn with the torch hull in dark red
    - missile motors burn as bright points and hits flash
    - Bend: coilgun slugs are drawn as faint tracers so a fight can be read. A real 2 kg slug would be invisible.
