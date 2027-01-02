# Project brief

Fill this in before any agent starts. `npm run setup` stops if an answer is missing or still says TODO. The answers below belong to the example. Replace them with yours.

## What am I looking at?
A small program that reads Wi-Fi signal readings from a file and lists the rooms where the signal is too weak.

## Who is it for?
Someone who walked a building with a phone and now has a list of numbers.

## What do they already know?
Which rooms they measured. They may not know what -67 dBm means, so the output has to say "too weak" in words.

## What will they have at the end?
A list of rooms to fix, the worst one first.

## What do they need before they start?
Node.js 20 or newer, and a file with one line per reading. No account, no cost.

## What is it not?
It doesn't say where to put an access point, and it doesn't measure anything.

## How do we know it worked?
`npm test` passes, and a person has compared the list with the readings.

## What can go wrong, and how do we go back?
A room that was never measured could look fine. Nothing is changed or deleted, so going back means using the last version.

## Who says yes?
The owner of this repository. No agent merges or releases.
