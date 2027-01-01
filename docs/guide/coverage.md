# Read and fix coverage

Open **3 Coverage**.

## Read the map

![Coverage of the sample office: green where the signal meets the requirement, red hatching at the right-hand end where it falls short](images/coverage.webp)

- **Green** meets the requirement, and darker is stronger.
- **Pale yellow** only just meets it.
- **Red hatching** falls short.
- **Lines** mark each 5 dB step and carry their value.

Move the pointer over the plan to read values in the bar at the bottom.

Use **Layer** above the plan to see something else:

| Question | Layer |
|---|---|
| Is the signal strong enough? | Primary signal |
| Can a client roam from here? | Secondary signal |
| Will interference hurt? | SINR, Co-channel overlap |
| What speed can I expect? | Data rate |
| Does it pass every requirement? | Requirement pass/fail |
| Can a tag be located here? | Asset tracking |

Check each **Band** and each **Floor**. The headline percentage covers only the floor, band and requirement named under it.

## Read the figures

| Line | Default requirement |
|---|---|
| Primary | −67 dBm or better |
| Secondary | −70 dBm or better |
| SNR | 25 dB or better |
| Co-channel | No more than 2 access points at −82 dBm |
| All four | Every one of the above |

A floor can look good on primary signal and still miss the others. In the Office sample, 96% meets primary but 82% meets all four.

## Design for voice or asset tracking

**Design for**, at the top of the panel, sets the requirements for you:

| Choice | What it asks for |
|---|---|
| General data | The defaults above |
| Voice handsets | −65 dBm primary, −67 dBm secondary, 25 dB SNR |
| Asset tracking | An access point within 21 m that hears the tag at −75 dBm, in at least three of four directions |

These are published design rules from equipment makers, not a standard, so check the guide for your handset or tag. The tag's transmit power is an assumption: set it with the slider. If you change a requirement yourself, the choice reads **Custom**.

Set the primary requirement and receiver height with the sliders. Raise the height for shelving, mezzanines or ceiling sensors.

## Find out why a room is weak

1. Under **Why is a room weak?**, pick the room or click it on the plan.
2. Read the explanation.
3. Select **Fix this room**.

The planner measures possible changes, such as moving an access point or adding one, and shows the best above the plan. Compare **Before** and **After**, then **Apply** or **Dismiss**.

![A proposed fix shown on the plan with before and after figures](images/fix-a-room.webp)

A fix is worked out on the same uncalibrated model as the map. Check that you can really mount and cable an access point there.

## Ask

**Ask**, at the top right, answers questions about the open design and proposes changes. It needs no language model. Try:

- `Review this design`
- `Where is coverage weakest?`
- `Fix Restrooms 1`

Nothing changes until you select **Apply**.

You can connect a model for freer wording. Open **Language model** in the Ask panel and give it an OpenAI-compatible server. The default is one on your own computer, at `http://localhost:11434/v1`. The planner then sends a digest of the open design to that server, so choose one you trust with it.

**Next:** [Checks and RF what-if](checks-and-what-if.md)
