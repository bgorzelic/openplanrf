# Checks and RF what-if

**Checks** asks whether the design follows the rules. **RF what-if** asks what happens on a bad day.

## Checks

Open **4 Checks**, or click the rules count at the bottom right.

There are 18 rules, covering signal, channel reuse, airtime, power over Ethernet, switch ports and more. The defaults are:

| Item | Default |
|---|---|
| Signal at the far wall of an access point's own room | −67 dBm or better |
| Signal from neighbors | −75 dBm or lower |
| Airtime | Under 50% |
| Power over Ethernet | Under 90% of the budget |
| Spare switch ports | 6 |

Failing rules come first, with passing ones folded below. Fix the failures, then decide whether each warning matters on your site.

One item, the acceptance tests, is for information only. The planner lists them, but you run them on site.

**A full pass is not proof of coverage.** The rules test the model, and the model is uncalibrated.

## RF what-if

Open **More tools**, then **RF what-if**.

1. Choose a **Scenario**.
2. Read how many access points are ok, watch, fail or down, and the change from the baseline.
3. The most affected are listed first.

<img src="images/rf-what-if.webp" width="360" alt="RF what-if with the crowded neighborhood scenario: 13 access points ok and 3 to watch">

| Scenario | Tests |
|---|---|
| High-density guidance, Capacity first | Other channel and capacity choices |
| Test-morning worst case | Everyone online at once |
| Crowded neighbourhood | Strong Wi-Fi from next door |
| Radar event | Losing channels to radar |
| Block and concrete | Heavier walls than you assumed |

In the Office sample, **Crowded neighbourhood** moves 3 of 16 access points from ok to watch.

You can also put a microwave oven, Bluetooth audio, a video sender, neighboring Wi-Fi or a weather radar in a room, and change the walls and noise with sliders.

**Trust the direction and the ranking, not the decibels.** It tells you which access points suffer first, not by exactly how much.

**Go back to the baseline when you finish.** Select **Reset to the baseline design**. The bar at the bottom right always names the scenario in use.

**Next:** [Survey and calibrate](survey-and-calibrate.md)
