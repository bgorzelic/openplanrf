# 001: List the weak rooms, worst first

**Problem:** The program reads the readings, but nobody can see which rooms need work.
**Done when:** `weakRooms(readings)` returns the rooms below -67 dBm, weakest first. A room measured more than once counts by its weakest reading. A room with no reading is listed as "not measured" and never left out.
**Check:** New tests for each of those three sentences. `npm test` passes.
**Leave alone:** How the file is read (`parseReadings`).
