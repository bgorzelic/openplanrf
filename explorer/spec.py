#!/usr/bin/env python3
"""Synthetic multi-floor, multi-building, multi-campus WLAN design -> model.json, onboarding.csv.
Illustrative only: not derived from any real site. Hardware is a vendor-neutral reference profile (REF-*), not a product. Run: python3 spec.py
Needs Node: tools/dress.mjs adds the walls, doors, room contents and AP reuse groups with the app's own code, so there is one copy of each rule."""
import csv, json, math, subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOM, CORR, FLOOR_H = 8.0, 3.0, 4.0
VLANS = [(10, "Staff"), (20, "Student"), (30, "IoT-displays"), (33, "IoT-printers"), (40, "Guest"), (99, "Mgmt")]
SSIDS = [
    {"name": "School", "vlan_by_group": {"staff": 10, "student": 20}, "auth": "802.1X", "security": "WPA3-Enterprise", "bands": ["5", "6"], "isolation": "per-role"},
    {"name": "IoT", "vlan": 30, "auth": "iPSK", "bands": ["2.4", "5"], "isolation": "none"},
    {"name": "Guest", "vlan": 40, "auth": "portal", "bands": ["5"], "isolation": "ssid-wide"},
]
RADIO = {  # widths in MHz, tx in dBm: starting points for a dense school, to be tuned in a pilot room
    "classroom": {"2.4": {"width": 20, "tx": 2}, "5": {"width": 20, "tx": 8}, "6": {"width": 40, "tx": 8}},
    "large_room": {"2.4": {"width": 20, "tx": 0}, "5": {"width": 20, "tx": 6}, "6": {"width": 40, "tx": 6}},
}
POLICY = {
    "roles": ["staff", "student", "iot-displays", "iot-printers", "guest"],
    "allow": [["staff", "iot-displays", "casting via per-room discovery gateway"], ["staff", "iot-printers", "print server"],
              ["student", "iot-printers", "print server"], ["staff", "internet", ""], ["student", "internet", ""], ["guest", "internet", ""]],
    "radius": {"servers": ["N-CORE-01", "S-CORE-01"]},
    "casting": {"gateway": "per-room", "serves": ["staff"]},
}
CORE_W = 6.0  # width of the strip at the end of each corridor: stairs on one side, an IT room and restrooms on the other. One corridor AP covers it.
# (name, archetype, col, row, w_cells, d_cells, ap_count); rows: 0 north of corridor, 1 south of it; d_cells 2 spans both rows
def classrooms(cols, prefix, floor):
    return [(f"{prefix}{floor}{r}{c+1}", "classroom", c, r, 1, 1, 1) for r in (0, 1) for c in range(cols)]

DEMO = {
    "N": {"id": 1, "name": "North Campus", "origin": (0, 0), "buildings": {
        "A": {"name": "Academic", "pos": (0, 0), "floors": [classrooms(4, "A", f) for f in (1, 2, 3)]},
        "B": {"name": "Commons", "pos": (46, 0), "floors": [
            [("Cafeteria", "cafeteria", 0, 0, 2, 1, 3), ("Library", "library", 2, 0, 2, 1, 3), ("Admin", "office", 0, 1, 1, 1, 1),
             ("Front office", "office", 1, 1, 1, 1, 1), ("Nurse", "office", 2, 1, 1, 1, 1), ("Storage", "storage", 3, 1, 1, 1, 0)],
            classrooms(4, "B", 2)]},
        "C": {"name": "Gym and auditorium", "pos": (0, 34), "floor_h": 8.0, "core": False, "it": (38, 21), "floors": [
            [("Gym", "gym", 0, 0, 3, 2, 4), ("Auditorium", "auditorium", 3, 0, 2, 2, 6)]],
            # name, archetype, x, z, w, d, APs at (x, z); one storey high, along the south side
            "extra": [("Event lobby", "corridor", 0, 19, 26, 4, [(13, 21)]), ("Event restrooms", "restroom", 26, 19, 10, 4, [(31, 21)]), ("Event IT room", "mechanical", 36, 19, 4, 4, [])]},
    }},
    "S": {"id": 2, "name": "South Annex", "origin": (150, 20), "buildings": {
        "D": {"name": "Annex", "pos": (150, 20), "floors": [classrooms(3, "D", f) for f in (1, 2)]},
    }},
}
# Entrances, in plan metres. The doors between rooms are worked out from the layout.
ENTRANCES = [{"building": "A", "at": [0, 9.5], "w": 1.8}, {"building": "B", "at": [46, 9.5], "w": 1.8}, {"building": "B", "at": [84, 9.5], "w": 1.8}, {"building": "C", "at": [13, 57], "w": 2.4},
             {"building": "C", "at": [0, 43.5], "w": 1.8}, {"building": "D", "at": [150, 29.5], "w": 1.8}]


LARGE = ("gym", "auditorium", "cafeteria", "library")

def ap_positions(x0, z0, w, d, n, arch=None, row=None):
    if arch == "classroom" and n == 1 and row in (0, 1):  # ceiling AP 2.5 m in from the corridor wall, where the cable run arrives
        return [(x0 + w / 2, z0 + d - 2.5 if row == 0 else z0 + 2.5)]
    if arch == "auditorium" and n > 1:  # side walls plus a catwalk AP over the front third (mirrors engine placement.mjs sideWalls)
        cat = 1 if n >= 5 else 0; k = n - cat; left = math.ceil(k / 2); right = k - left; inset = 0.6; long_z = d >= w; out = []
        for m, at in ((left, (x0 if long_z else z0) + inset), (right, (x0 + w if long_z else z0 + d) - inset)):
            out += [((at, z0 + d * (i + .5) / m) if long_z else (x0 + w * (i + .5) / m, at)) for i in range(m)]
        if cat: out.append((x0 + w / 2, z0 + d * .25) if long_z else (x0 + w * .25, z0 + d / 2))
        return out
    if n == 1: return [(x0 + w / 2, z0 + d / 2)]
    if n == 2: return [(x0 + w * 0.25, z0 + d / 2), (x0 + w * 0.75, z0 + d / 2)]
    if n == 3: return [(x0 + w * (i + .5) / 3, z0 + d / 2) for i in range(3)]
    cols = 2 if n == 4 else 3
    rows = math.ceil(n / cols)
    return [(x0 + w * (c + .5) / cols, z0 + d * (r + .5) / rows) for r in range(rows) for c in range(cols)][:n]

def build():
    global CAMPUSES
    CAMPUSES = DEMO
    devices, links, rooms = [], [], []
    def add(d): devices.append(d); return d
    n_ap = 0
    for ckey, camp in CAMPUSES.items():
        for bi, (bkey, b) in enumerate(camp["buildings"].items()):
            bx, bz = b["pos"]; fh = b.get("floor_h", FLOOR_H)
            for fi, froom in enumerate(b["floors"], 1):
                y0 = (fi - 1) * fh
                width = max(c + w for _, _, c, _, w, _, _ in froom) * ROOM; core = b.get("core", True); cx = bx + width; it = b.get("it", (width + 1.5, ROOM + CORR + 3))
                if any(row == 1 and dc == 1 for _, _, _, row, _, dc, _ in froom) and not any(a == "corridor" for _, a, *_ in froom):
                    rooms.append({"campus": ckey, "building": bkey, "floor": fi, "name": f"{bkey}{fi} corridor", "archetype": "corridor", "box": [bx, y0, bz + ROOM, width + (CORE_W if core else 0), fh, CORR]})
                closet = add({"id": f"{ckey}-{bkey}{fi}-SW-01", "type": "access-switch", "model": "REF-ACCESS-24", "campus": ckey, "building": bkey, "floor": fi,
                              "pos": [bx + it[0], y0 + (3.4 if fi == 1 and bkey in "AD" else 2.2), bz + it[1]], "watts_budget": 720, "ports": 24, "extra_poe_ports": 0, "uplinks": 2})
                for name, arch, col, row, wc, dc, naps in froom:
                    x0 = bx + col * ROOM; z0 = bz + (0 if row == 0 else ROOM + CORR); w, d = wc * ROOM, dc * ROOM
                    if dc == 2: z0 = bz; d = ROOM * 2 + CORR
                    if arch == "corridor": z0 = bz + ROOM; d = CORR
                    rooms.append({"campus": ckey, "building": bkey, "floor": fi, "name": name, "archetype": arch, "box": [x0, y0, z0, w, fh, d]})
                    for k, (px, pz) in enumerate(ap_positions(x0, z0, w, d, naps, arch, row), 1):
                        n_ap += 1
                        ap = add({"id": f"{ckey}-{bkey}{fi}-AP-{n_ap:02d}", "type": "ap", "model": "REF-AP", "campus": ckey, "building": bkey, "floor": fi,
                                  "room": name, "archetype": arch, "pos": [px, y0 + fh - 0.3, pz], "watts": 30, "group": None})
                        links.append({"a": ap["id"], "b": closet["id"], "kind": "cable"})
                south = bz + ROOM + CORR
                strip = [(f"{bkey}{fi} stairs", "stair", cx, bz, CORE_W, ROOM, []), (f"{bkey}{fi} IT room", "mechanical", cx, south, 3.0, ROOM, []), (f"{bkey}{fi} restrooms", "restroom", cx + 3.0, south, 3.0, ROOM, [])] if core else []
                more = [(n, a, bx + x, bz + z, w, d, [(bx + px, bz + pz) for px, pz in at]) for n, a, x, z, w, d, at in (b.get("extra", []) if fi == 1 else [])]
                for name, arch, x0, z0, w, d, at in strip + more:
                    rooms.append({"campus": ckey, "building": bkey, "floor": fi, "name": name, "archetype": arch, "box": [x0, y0, z0, w, FLOOR_H, d]})
                wanted = [(name, arch, px, pz) for name, arch, *_, at in more for px, pz in at] + ([(f"{bkey}{fi} corridor", "corridor", cx + 3.5, bz + ROOM + CORR - 0.6)] if core else [])
                for name, arch, px, pz in wanted:
                    n_ap += 1
                    ap = add({"id": f"{ckey}-{bkey}{fi}-AP-{n_ap:02d}", "type": "ap", "model": "REF-AP", "campus": ckey, "building": bkey, "floor": fi, "room": name, "archetype": arch, "pos": [px, y0 + FLOOR_H - 0.3, pz], "watts": 30, "group": None})
                    links.append({"a": ap["id"], "b": closet["id"], "kind": "cable"})
    # core network
    def pos_of(i): return next(d for d in devices if d["id"] == i)["pos"]
    isp_a = add({"id": "N-ISP-A", "type": "isp", "model": "circuit", "campus": "N", "pos": [-20, 0, -30]})
    isp_b = add({"id": "N-ISP-B", "type": "isp", "model": "circuit", "campus": "N", "pos": [-20, 0, -20]})
    fw1 = add({"id": "N-FW-01", "type": "firewall", "model": "REF-FW", "campus": "N", "building": "A", "floor": 1, "pos": [33.5, 1.1, 14], "vpn_role": "hub"})
    fw2 = add({"id": "N-FW-02", "type": "firewall", "model": "REF-FW", "campus": "N", "building": "A", "floor": 1, "pos": [33.5, 1.9, 14]})
    core_n = add({"id": "N-CORE-01", "type": "core-switch", "model": "REF-CORE-48", "campus": "N", "building": "A", "floor": 1, "pos": [33.5, 2.65, 14], "ports": 48})
    pdu_n = add({"id": "N-PDU-01", "type": "pdu", "model": "PDU", "campus": "N", "building": "A", "floor": 1, "pos": [33.5, 0.45, 14]})
    isp_c = fw_s = g1 = core_s = None
    if "S" in CAMPUSES:
        isp_c = add({"id": "S-ISP-C", "type": "isp", "model": "circuit", "campus": "S", "pos": [130, 0, 0]})
        fw_s = add({"id": "S-FW-01", "type": "firewall", "model": "REF-FW", "campus": "S", "building": "D", "floor": 1, "pos": [175.5, 1.1, 34], "vpn_role": "spoke"})
        g1 = add({"id": "S-GW-01", "type": "gateway", "model": "REF-5G", "campus": "S", "building": "D", "floor": 1, "pos": [175.5, 1.1, 36.5]})
        core_s = add({"id": "S-CORE-01", "type": "core-switch", "model": "REF-CORE-48", "campus": "S", "building": "D", "floor": 1, "pos": [175.5, 2.2, 34], "ports": 48})
    dash = add({"id": "DASHBOARD", "type": "cloud", "model": "Dashboard (cloud)", "campus": "N", "pos": [96, 46, -34]})
    pairs = [(isp_a, fw1, "wan"), (isp_b, fw2, "wan"), (fw1, fw2, "ha"), (fw1, core_n, "fiber"), (fw2, core_n, "fiber"), (pdu_n, core_n, "mgmt"), (dash, fw1, "mgmt")]
    if fw_s: pairs += [(isp_c, fw_s, "wan"), (g1, fw_s, "wan"), (fw_s, core_s, "fiber"), (fw1, fw_s, "vpn"), (dash, fw_s, "mgmt")]
    for a, b, k in pairs:
        links.append({"a": a["id"], "b": b["id"], "kind": k})
    for sw in [d for d in devices if d["type"] == "access-switch"]:
        core = core_n if sw["campus"] == "N" else core_s
        for _ in range(2): links.append({"a": sw["id"], "b": core["id"], "kind": "fiber"})
    # addressing and zero-touch config per device
    bidx = {b: i for camp in CAMPUSES.values() for i, b in enumerate(camp["buildings"])}
    vidx = {v: i for i, (v, _) in enumerate(VLANS)}
    subnets = [{"campus": c, "building": b, "vlan": v, "cidr": f"10.{CAMPUSES[c]['id']}.{bidx[b] * 10 + vidx[v]}.0/24"}
               for c, camp in CAMPUSES.items() for b in camp["buildings"] for v, _ in VLANS]
    counters = {}
    onboard = []
    for dv in devices:
        c, b = dv.get("campus", "N"), dv.get("building", "A")
        k = counters.setdefault((c, b), 10); counters[(c, b)] = k + 1
        dv["mgmt_ip"] = f"10.{CAMPUSES[c]['id']}.{bidx.get(b, 0) * 10 + vidx[99]}.{k}" if dv["type"] not in ("isp", "cloud") else None
        dv["serial"] = f"SN-MOCK-{len(onboard) + 1:04d}" if dv["type"] not in ("isp", "cloud") else None
        dv["state"] = "draft"
        sw_links = [l for l in links if l["kind"] == "cable" and l["a"] == dv["id"]]
        if dv["type"] == "ap":
            sw = sw_links[0]["b"]
            port = sum(1 for l in links if l["kind"] == "cable" and l["b"] == sw and links.index(l) <= links.index(sw_links[0]))
            dv["closet"], dv["port"] = sw, port
            dv["ztp"] = {"kind": "access-point", "label": dv["id"], "model": "REF-AP", "network": CAMPUSES[c]["name"], "serial": dv["serial"],
                         "location": {"building": CAMPUSES[c]["buildings"][b]["name"], "floor": dv["floor"], "room": dv["room"], "xyz_m": [round(v, 1) for v in dv["pos"]]},
                         "uplink": {"switch": sw, "port": port, "poe": "802.3at"},
                         "radio_profile": (prof := "large_room" if dv["archetype"] in LARGE else "classroom"), "radio": RADIO[prof],
                         "reuse_group": dv["group"], "ssids": [s["name"] for s in SSIDS], "mgmt_ip": dv["mgmt_ip"]}
        elif dv["type"] == "access-switch":
            aps = [l["a"] for l in links if l["kind"] == "cable" and l["b"] == dv["id"]]
            dv["ztp"] = {"kind": "switch", "label": dv["id"], "model": "REF-ACCESS-24", "serial": dv["serial"], "mgmt_ip": dv["mgmt_ip"],
                         "ports": [{"port": i + 1, "profile": "ap_port", "poe": True, "native_vlan": 99, "allowed_vlans": [10, 20, 30, 33, 40, 99], "device": a} for i, a in enumerate(aps)],
                         "uplinks": [{"port": f"SFP28-{i + 1}", "mode": "trunk", "allowed_vlans": "all"} for i in range(2)]}
        elif dv["type"] == "firewall":
            dv["ztp"] = {"kind": "firewall", "label": dv["id"], "model": dv["model"], "serial": dv["serial"], "mgmt_ip": dv["mgmt_ip"],
                         "vlan_gateways": [{"vlan": s["vlan"], "cidr": s["cidr"]} for s in subnets if s["campus"] == c and s["building"] == b],
                         "ha": "pair" if c == "N" else "single", "autovpn": dv.get("vpn_role")}
        elif dv["type"] in ("core-switch", "pdu", "gateway"):
            dv["ztp"] = {"kind": dv["type"], "label": dv["id"], "model": dv["model"], "serial": dv["serial"], "mgmt_ip": dv["mgmt_ip"]}
        if dv["serial"]:
            onboard.append([dv["id"], dv["model"], dv["serial"], CAMPUSES[c]["name"], dv.get("building", ""), dv.get("floor", ""), dv.get("room", ""), dv.get("closet", ""), dv.get("port", "")])
    model = {"campuses": {k: {"id": v["id"], "name": v["name"], "buildings": {b: {"name": x["name"], "pos": x["pos"], "floor_h": x.get("floor_h", FLOOR_H), "floors": len(x["floors"])} for b, x in v["buildings"].items()}} for k, v in CAMPUSES.items()},
             "rooms": rooms, "devices": devices, "links": links, "vlans": [{"id": v, "name": n} for v, n in VLANS], "ssids": SSIDS, "subnets": subnets, "radio": RADIO, "policy": POLICY, "entrances": ENTRANCES}
    (HERE / "model.json").write_text(json.dumps(model, indent=1))
    subprocess.run(["node", str(HERE / "tools" / "dress.mjs"), str(HERE / "model.json")], check=True)
    with open(HERE / "onboarding.csv", "w", newline="") as f:
        w = csv.writer(f); w.writerow(["label", "model", "serial", "network", "building", "floor", "room", "closet", "port"]); w.writerows(onboard)
    print(f"{n_ap} APs, {sum(1 for d in devices if d['type'] == 'access-switch')} access switches, {len(devices)} devices, {len(links)} links, {len(rooms)} rooms")

if __name__ == "__main__":
    import sys
    build()
