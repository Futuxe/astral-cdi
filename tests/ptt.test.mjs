import test from 'node:test';
import assert from 'node:assert/strict';
import { createPushToTalk } from '../ptt.mjs';
function setup(rejectValue) {
 const calls={permission:0,trackStops:0,starts:0,stops:0,errors:[],complete:0,states:[]};
 const stream={getTracks:()=>[{stop:()=>calls.trackStops++}]};
 class Recorder { state='inactive'; constructor(got){assert.equal(got,stream)} start(){calls.starts++;this.state='recording'} stop(){calls.stops++;this.state='inactive'} }
 const mediaDevices={async getUserMedia(){calls.permission++;if(rejectValue)throw rejectValue;return stream}};
 return {calls,controller:createPushToTalk({mediaDevices,Recorder,onState:s=>calls.states.push(s),onError:e=>calls.errors.push(e),onComplete:()=>calls.complete++}),stream};
}
test('permission is requested only after explicit start',async()=>{const {calls,controller}=setup();assert.equal(calls.permission,0);await controller.start();assert.equal(calls.permission,1);assert.equal(controller.state,'listening')});
test('stop closes capture tracks and completes',async()=>{const {calls,controller}=setup();await controller.start();controller.stop();assert.equal(calls.stops,1);assert.equal(calls.trackStops,1);assert.equal(calls.complete,1);assert.equal(controller.state,'idle')});
test('cancel closes capture without completion',async()=>{const {calls,controller}=setup();await controller.start();controller.stop(true);assert.equal(calls.trackStops,1);assert.equal(calls.complete,0)});
test('permission errors restore idle and are reported',async()=>{const denied=Object.assign(new Error('denied'),{name:'NotAllowedError'});const {calls,controller}=setup(denied);await controller.start();assert.equal(controller.state,'idle');assert.equal(calls.errors[0],denied)});
test('cancel during pending permission stops the late stream',async()=>{let resolve;const calls={stopped:0,complete:0};const stream={getTracks:()=>[{stop:()=>calls.stopped++}]};const controller=createPushToTalk({mediaDevices:{getUserMedia:()=>new Promise(r=>resolve=r)},Recorder:class{},onComplete:()=>calls.complete++});const pending=controller.start();controller.stop(true);resolve(stream);await pending;assert.equal(calls.stopped,1);assert.equal(calls.complete,0);assert.equal(controller.state,'idle')});
test('missing recorder support stops tracks and reports an error', async () => {
  let stopped = 0;
  let error;
  const stream = { getTracks: () => [{ stop: () => stopped++ }] };
  const controller = createPushToTalk({ mediaDevices: { getUserMedia: async () => stream }, Recorder: undefined, onError: (value) => { error = value; } });
  await controller.start();
  assert.equal(controller.state, 'idle');
  assert.equal(stopped, 1);
  assert.equal(error.message, 'recording_unavailable');
});
test('repeated start does not request another microphone stream while active', async () => {
  const { calls, controller } = setup();
  await controller.start();
  await controller.start();
  assert.equal(calls.permission, 1);
  controller.stop(true);
});
