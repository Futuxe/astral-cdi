import test from 'node:test';
import assert from 'node:assert/strict';
import { createPushToTalk } from '../ptt.mjs';
function setup(rejectValue) {
 const calls={permission:0,trackStops:0,errors:[],complete:0,states:[]};
 const stream={getTracks:()=>[{stop:()=>calls.trackStops++}]};
 const mediaDevices={async getUserMedia(){calls.permission++;if(rejectValue)throw rejectValue;return stream}};
 return {calls,controller:createPushToTalk({mediaDevices,onState:s=>calls.states.push(s),onError:e=>calls.errors.push(e),onComplete:()=>calls.complete++}),stream};
}
test('permission is requested only after explicit start',async()=>{const {calls,controller}=setup();assert.equal(calls.permission,0);await controller.start();assert.equal(calls.permission,1);assert.equal(controller.state,'listening')});
test('stop closes capture tracks and completes',async()=>{const {calls,controller}=setup();await controller.start();controller.stop();assert.equal(calls.trackStops,1);assert.equal(calls.complete,1);assert.equal(controller.state,'idle')});
test('cancel closes capture without completion',async()=>{const {calls,controller}=setup();await controller.start();controller.stop(true);assert.equal(calls.trackStops,1);assert.equal(calls.complete,0)});
test('permission errors restore idle and are reported',async()=>{const denied=Object.assign(new Error('denied'),{name:'NotAllowedError'});const {calls,controller}=setup(denied);await controller.start();assert.equal(controller.state,'idle');assert.equal(calls.errors[0],denied)});
test('cancel during pending permission stops the late stream',async()=>{let resolve;const calls={stopped:0,complete:0};const stream={getTracks:()=>[{stop:()=>calls.stopped++}]};const controller=createPushToTalk({mediaDevices:{getUserMedia:()=>new Promise(r=>resolve=r)},onComplete:()=>calls.complete++});const pending=controller.start();controller.stop(true);resolve(stream);await pending;assert.equal(calls.stopped,1);assert.equal(calls.complete,0);assert.equal(controller.state,'idle')});
test('meter initialization failure releases the stream and reports an error', async () => {
  let stopped = 0;
  let error;
  const stream = { getTracks: () => [{ stop: () => stopped++ }] };
  const controller = createPushToTalk({ mediaDevices: { getUserMedia: async () => stream }, onState: state => { if (state === 'listening') throw new Error('meter_unavailable'); }, onError: (value) => { error = value; } });
  await controller.start();
  assert.equal(controller.state, 'idle');
  assert.equal(stopped, 1);
  assert.equal(error.message, 'meter_unavailable');
});
test('repeated start does not request another microphone stream while active', async () => {
  const { calls, controller } = setup();
  await controller.start();
  await controller.start();
  assert.equal(calls.permission, 1);
  controller.stop(true);
});
