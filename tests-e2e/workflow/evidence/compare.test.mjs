import test from 'node:test';
import assert from 'node:assert/strict';
import { groupedErrors } from '../../../explorer/field/survey/compare.js';

// Synthetic readings. Freeze both the array and the rows to catch changes to
// the observations that feed the tabular view, summary statistics and fit.
const point = (x,y,error,ap,band='5') => Object.freeze({
  x,y,ap,band,error,rssi:-60,predicted:-60+error,
});

test('one marker per location retains the largest signed residual by magnitude',()=>{
  const input=Object.freeze([
    point(1,23,6,'A'), point(12,3,-3,'A'), point(1,23,-9,'B','2.4'),
    point(12,3,8,'C'), point(1,23,1,'B','6'), point(12,3,0,'D'),
    point(1,23.001,0,'A')
  ]);
  const before=structuredClone(input);
  const result=groupedErrors(input);
  assert.deepEqual(result,[before[2],before[3],before[6]]);
  assert.deepEqual(input,before);
  assert.equal(input.length,7);
  // Refiltering on one AP must compare its own readings from the original set.
  assert.deepEqual(groupedErrors(input.filter(p=>p.ap==='A')),[before[0],before[1],before[6]]);
});

test('equal absolute errors use the first worst reading in input order',()=>{
  const weak=point(0,0,2,'A'),under=point(0,0,-8,'B'),over=point(0,0,8,'C');
  for(const [first,second] of [[under,over],[over,under]]){
    const input=Object.freeze([weak,first,second,weak]);
    for(let run=0;run<3;run++) assert.deepEqual(groupedErrors(input),[first]);
  }
  assert.deepEqual(groupedErrors([]),[]);
});
