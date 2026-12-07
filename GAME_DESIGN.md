# Big Top Trapeze — design

**Pitch:** let go at the perfect moment and fly to the top of the circus tent.

## Core loop

1. Hang on a trapeze. Hold the button to swing; each pass through the bottom pumps the amplitude by a fixed step up to a cap.
2. Release: the flyer leaves on the tangent with the bar's speed (boosted for drama) and flies a ballistic arc.
3. Press again in mid-air: if the hands are within reach of any bar, the flyer catches it and keeps its momentum on the new swing.
4. No bar in reach when falling below the net: bounce, lose one of three nets, start again from the last bar caught.
5. Height of the highest bar caught is the score; catches in the outer third of reach add 50–200 style points.

## Forgiveness

- Catch radius 110 units (about half the rope length). Roughly half of all release times from the first bar land a catch.
- A dotted predicted path shows for the first three catches, during the swing and the first moments of flight.
- The empty bar glows when the hands are in reach.

## Bars

Generated lazily from the run seed, each 130–280 units above the previous one and 200–340 across, inside the tent walls.

- **Still** (from bar 1): small sway.
- **Sway** (from bar 2, pink bar): large sway; time the catch with it.
- **High** (from bar 4, gold ropes and star): a bigger gap up.
- **Clown** (from bar 6): a clown on a unicycle rides the rigging point back and forth along a wire.

## Look

Red-and-gold circus tent at night: dark red stripes, bunting with twinkling lights, a spotlight that follows the flyer, a rope net that sags when hit. The camera keeps the flyer about 40% up the screen and the net above the bottom prompt.

## Later milestones

Juice and sound (milestone 2), high scores with three-letter initials (hold to lock about 0.35 s), attract mode, release builds.
