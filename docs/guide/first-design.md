# Your first design

You will open a sample office, find a weak room, fix it and download a report. You need the planner open in a browser ([download it here](https://github.com/bgorzelic/openplanrf/releases/latest/download/openplanrf-planner.html)).

## 1. Create the project

![Projects page: four sample projects with coverage maps, and buttons for Back up, Restore, Import floor plan and New project](images/projects.webp)

The first page lists your projects. Four samples are already there to explore.

1. Select **New project**.
2. Type a name.
3. Choose the **Office** scenario and select the create button at the bottom.

![New project window with the Office scenario selected](images/new-project.webp)

The planner draws the building, places the access points and predicts the coverage. For Office you get 2 floors, 22 rooms and 16 access points.

**Instead of a scenario,** you can type a sentence under **Or describe your site** on the first page, such as "A three-storey primary school with 24 classrooms and a gym", then select **Draft a project**. This works without a language model, by matching keywords. Check the result: that sentence gave 28 rooms on 3 floors.

## 2. Find your way around

![The workspace: five numbered steps on the left, the Coverage panel, and the floor plan with its coverage map](images/coverage.webp)

- **Left:** the five steps, in order. The line under each shows where the design stands.
- **Middle:** the panel for the step you picked.
- **Right:** the floor plan. Above it, choose the **Floor**, **Layer**, **Band** and **SSID**.
- **Top:** switch between **Plan**, **3D**, **Logical** and **Outdoor survey**.
- **More tools:** what-if, calibration and settings.

## 3. Find the weak spot

Open **3 Coverage**. Floor 1 meets −67 dBm on 5 GHz over 96% of its area. The list of weakest areas starts with **Restrooms 1** at −70 dBm, and the plan shows it hatched in red.

## 4. Fix it

1. Select **Ask** at the top right.
2. Type `Fix Restrooms 1` and select **Send**.

![A proposed new access point on the plan, with Before, After, Apply and Dismiss buttons above it](images/fix-a-room.webp)

The planner proposes a change above the plan and shows what it would do. Here, a new access point AP-17 in the corridor takes the room from 54% to 100% on primary signal.

3. Switch between **Before** and **After** to compare. The other button offers a different fix, moving AP-07.
4. Select **Apply** to keep it, or **Dismiss**. **Undo** at the top reverses it.

After applying, coverage reads 99%.

## 5. Check and deliver

1. Open **4 Checks**. This design passes all 17 rules.
2. Open **5 Deliver**. The bill of materials now counts 17 access points, and the report is on the right.
3. Select **Download report** to save it as a web page, or **Print** to make a PDF.

![The Deliver step: bill of materials on the left and the report cover on the right](images/deliver.webp)

*This picture was taken before the fix, so it counts 16.*

Your project saves itself in this browser. Before you rely on that, read [Projects and backups](projects-and-backups.md).

**Next:** [Bring in a floor plan](floor-plan.md)
