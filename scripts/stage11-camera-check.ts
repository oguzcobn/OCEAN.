import * as assert from 'node:assert/strict';
import { CameraController } from '../src/engine/CameraController';
// Exercise the actual new method on an isolated controller fixture; no renderer needed.
const state={settings:{mode:'underwater'},isBoatDrivingFn:()=>false,yaw:0,targetPos:{x:0,y:-3,z:0},hasActiveTransition:true};
const controller=Object.assign(Object.create(CameraController.prototype),state) as CameraController;
const floor=()=>-8;
assert.equal(controller.nudgeDive(1,0,floor),true);assert.equal(state.targetPos.z,-3);
assert.equal(controller.nudgeDive(0,1,floor),true);assert.equal(state.targetPos.x,3);
console.log('PASS forward and right 3m step');
const before={...state.targetPos};assert.equal(controller.nudgeDive(1,0,(_x,z)=>z<-4?-2:-8),false);assert.deepEqual(state.targetPos,before);
assert.equal(controller.nudgeDive(1,0,()=>NaN),false);console.log('PASS intermediate terrain and invalid floor guard');
assert.equal(controller.nudgeDive(2,0,floor),false);assert.equal(controller.nudgeDive(NaN,0,floor),false);
state.settings.mode='water-level';assert.equal(controller.nudgeDive(1,0,floor),false);console.log('PASS input and non-dive mode guard');
console.log('3/3 Stage 11 camera method checks; isolated controller fixture');
