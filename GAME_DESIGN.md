# Big Top Trapeze — design

**Pitch:** let go at the perfect moment and fly to the top of the circus tent.

## Core loop

1. Hang on a trapeze. Hold the button to swing; each pass through the bottom pumps the amplitude by a fixed step up to a cap.
2. Release: the flyer leaves on the tangent with the bar's speed (boosted for drama) and flies a ballistic arc.
3. Press again in mid-air: if the hands are within reach of any bar, the flyer catches it and keeps its momentum on the new swing.
4. No bar in reach when falling below the net: bounce, lose one of three nets, start again from the last bar caught.
5. Height of the highest bar caught is the score; catches in the outer third of reach add 50–200 style points.
6. Catch the golden trapeze (bar 20) at the top of the tent to clear it: +1000, plus 500 per net left.

## Feel

- Every catch freezes the world for 70 ms (hit-stop), dips the camera a little (the only camera motion; nothing shakes while idle), puffs chalk dust and squashes the flyer. Letting go stretches it.
- **Perfect** catches (hands within 40% of reach) build a combo: each one in a row adds 25 × the combo (capped at ×8), and the chime climbs a pentatonic step.
- **Close one** catches (outer third of reach) run the world at 30% speed for half a second, with a crowd "ooooh-AH".
- A fall that passed within 1.6 × reach of a bar is a near miss: the net bounce adds a disappointed "ooooh" to the sad trombone.
- The audience along the bottom jumps and waves after catches and slumps after misses.

## Finale

Catching the golden trapeze: fireworks rise from the bottom, a confetti storm, the audience grows and cheers, a giant BRAVO! stamps in with a zoom and a short shake, and the tally counts height, style, the golden-trapeze bonus and nets left into the total. An original calliope waltz in 3/4 plays over the crowd. Presses are ignored for 1.5 s, then skip to the result; it ends on its own after 8 s.

## Forgiveness

- Catch radius 110 units (about half the rope length). Roughly half of all release times from the first bar land a catch.
- A dotted predicted path shows for the first three catches, during the swing and the first moments of flight.
- The empty bar glows when the hands are in reach.

## Bars

Generated lazily from the run seed up to the golden trapeze, each 130–280 units above the previous one and 200–340 across, inside the tent walls.

- **Still** (from bar 1): small sway.
- **Sway** (from bar 2, pink bar): large sway; time the catch with it.
- **High** (from bar 4, gold ropes and star): a bigger gap up.
- **Clown** (from bar 6): a clown on a unicycle rides the rigging point back and forth along a wire.
- **Golden** (bar 20): haloed, ringed with stars, barely swaying.

## Look

Red-and-gold circus tent at night: dark red stripes, bunting with twinkling lights, a spotlight that follows the flyer, a rope net that sags when hit. The camera keeps the flyer about 40% up the screen and the net above the bottom prompt.

## Cabinet loop

The top ten local scores use three initials. A tap advances the active letter; holding for about 0.35 seconds locks it, and ten idle seconds finish the entry. The HUD shows the saved or live HI SCORE.

After 30 seconds idle on title or game over, attract mode holds a title for 6 seconds, plays a real seeded demo for 30 seconds, then shows scores and controls for 10 seconds each. A press or C returns to the waiting screen without starting a run or using a credit.
