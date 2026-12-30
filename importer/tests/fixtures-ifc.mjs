// Minimal IFC2X3 model written by hand (millimetres): one storey, a straight layered wall, a wall rotated 30 degrees,
// a door, a window and a space named "101" / "Classroom". Used to test the IFC reader with web-ifc in Node.
const gid = (n) => `0${String(n).padStart(21, '0')}`; // 22-character GlobalId
const ext = (id, cx, cy, xdim, ydim, h) => [
  `#${id}=IFCCARTESIANPOINT((${cx},${cy}));`, `#${id + 1}=IFCAXIS2PLACEMENT2D(#${id},$);`,
  `#${id + 2}=IFCRECTANGLEPROFILEDEF(.AREA.,$,#${id + 1},${xdim},${ydim});`, `#${id + 3}=IFCEXTRUDEDAREASOLID(#${id + 2},#11,#9,${h});`,
  `#${id + 4}=IFCSHAPEREPRESENTATION(#12,'Body','SweptSolid',(#${id + 3}));`, `#${id + 5}=IFCPRODUCTDEFINITIONSHAPE($,$,(#${id + 4}));`];
const place = (id, x, y, dx = 1, dy = 0) => [`#${id}=IFCCARTESIANPOINT((${x},${y},0.));`, `#${id + 1}=IFCDIRECTION((${dx},${dy},0.));`, `#${id + 2}=IFCAXIS2PLACEMENT3D(#${id},#9,#${id + 1});`, `#${id + 3}=IFCLOCALPLACEMENT(#18,#${id + 2});`];
export function sampleIfc() {
  const c30 = Math.cos(Math.PI / 6).toFixed(6), s30 = Math.sin(Math.PI / 6).toFixed(6);
  return `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');
FILE_NAME('fixture.ifc','2026-10-30T00:00:00',(''),(''),'','','');
FILE_SCHEMA(('IFC2X3'));
ENDSEC;
DATA;
#1=IFCPERSON($,$,'',$,$,$,$,$);
#2=IFCORGANIZATION($,'Fixture',$,$,$);
#3=IFCPERSONANDORGANIZATION(#1,#2,$);
#4=IFCAPPLICATION(#2,'1','fixture','fixture');
#5=IFCOWNERHISTORY(#3,#4,$,.ADDED.,$,$,$,0);
#6=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#7=IFCUNITASSIGNMENT((#6));
#8=IFCCARTESIANPOINT((0.,0.,0.));
#9=IFCDIRECTION((0.,0.,1.));
#10=IFCDIRECTION((1.,0.,0.));
#11=IFCAXIS2PLACEMENT3D(#8,#9,#10);
#12=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#11,$);
#13=IFCPROJECT('${gid(13)}',#5,'Fixture project',$,$,$,$,(#12),#7);
#14=IFCLOCALPLACEMENT($,#11);
#15=IFCSITE('${gid(15)}',#5,'Site',$,$,#14,$,$,.ELEMENT.,$,$,$,$,$);
#16=IFCLOCALPLACEMENT(#14,#11);
#17=IFCBUILDING('${gid(17)}',#5,'Building',$,$,#16,$,$,.ELEMENT.,$,$,$);
#18=IFCLOCALPLACEMENT(#16,#11);
#19=IFCBUILDINGSTOREY('${gid(19)}',#5,'Level 1',$,$,#18,$,$,.ELEMENT.,0.);
#20=IFCRELAGGREGATES('${gid(20)}',#5,$,$,#13,(#15));
#21=IFCRELAGGREGATES('${gid(21)}',#5,$,$,#15,(#17));
#22=IFCRELAGGREGATES('${gid(22)}',#5,$,$,#17,(#19));
${place(30, 0, 0).join('\n')}
${ext(34, 3000, 0, 6000, 162.5, 3000).join('\n')}
#40=IFCWALLSTANDARDCASE('${gid(40)}',#5,'Wall A',$,$,#33,#39,$);
${place(41, 0, 4000, c30, s30).join('\n')}
${ext(45, 2000, 0, 4000, 200, 3000).join('\n')}
#51=IFCWALL('${gid(51)}',#5,'Wall B',$,$,#44,#50,$);
${place(52, 1000, -50).join('\n')}
${ext(56, 450, 50, 900, 100, 2100).join('\n')}
#62=IFCDOOR('${gid(62)}',#5,'Door 1',$,$,#55,#61,$,2100.,900.);
${place(63, 4000, -50).join('\n')}
${ext(67, 750, 50, 1500, 100, 1200).join('\n')}
#73=IFCWINDOW('${gid(73)}',#5,'Window 1',$,$,#66,#72,$,1200.,1500.);
${place(74, 0, 100).join('\n')}
${ext(78, 3000, 1500, 6000, 3000, 3000).join('\n')}
#84=IFCSPACE('${gid(84)}',#5,'101',$,$,#77,#83,'Classroom',.ELEMENT.,.INTERNAL.,$);
#85=IFCRELAGGREGATES('${gid(85)}',#5,$,$,#19,(#84));
#86=IFCRELCONTAINEDINSPATIALSTRUCTURE('${gid(86)}',#5,$,$,(#40,#51,#62,#73),#19);
#90=IFCMATERIAL('Brick, Common');
#91=IFCMATERIAL('Mineral wool insulation');
#92=IFCMATERIAL('Gypsum Wall Board');
#93=IFCMATERIALLAYER(#90,100.,$);
#94=IFCMATERIALLAYER(#91,50.,$);
#95=IFCMATERIALLAYER(#92,12.5,$);
#96=IFCMATERIALLAYERSET((#93,#94,#95),'Exterior 162.5');
#97=IFCMATERIALLAYERSETUSAGE(#96,.AXIS2.,.POSITIVE.,-81.25);
#98=IFCRELASSOCIATESMATERIAL('${gid(98)}',#5,$,$,(#40),#97);
#99=IFCMATERIAL('Concrete, Cast-in-Place');
#100=IFCRELASSOCIATESMATERIAL('${gid(100)}',#5,$,$,(#51),#99);
ENDSEC;
END-ISO-10303-21;
`;
}
