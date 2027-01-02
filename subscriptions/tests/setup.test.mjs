import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {create,act} from 'react-test-renderer';
import {apply} from '../bundles/claude-subscription/plugin.js';
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const text=node=>typeof node==='string'?node:(node.children||[]).map(text).join('');
const CLAUDE_MODELS=[
 {value:'default',resolvedModel:'claude-opus-5-6',displayName:'Default (recommended)',supportsEffort:true,supportedEffortLevels:['low','medium','high','xhigh','max']},
 {value:'opus',resolvedModel:'claude-opus-5-6',displayName:'Opus 5.6',supportsEffort:true,supportedEffortLevels:['low','medium','high','xhigh','max']},
 {value:'fable',resolvedModel:'claude-fable-5-2',displayName:'Fable 5.2',supportsEffort:true,supportedEffortLevels:['low','medium','high','xhigh','max']},
 {value:'sonnet',resolvedModel:'claude-sonnet-5-6',displayName:'Sonnet 5.6',supportsEffort:true,supportedEffortLevels:['low','medium','high','xhigh','max']},
 {value:'claude-opus-5-5',resolvedModel:'claude-opus-5-5',displayName:'Opus 5.5',overflow:true,supportsEffort:true,supportedEffortLevels:['low','medium','high','xhigh','max']},
 {value:'claude-haiku-4-5-20251001',resolvedModel:'claude-haiku-4-5-20251001',displayName:'Haiku 4.5',overflow:true},
];
test('creation blocks signed-out users, signs in locally, lists exact resolved Claude models and pins choices',async()=>{
 let type,cleanup,signedIn=false,ready=false,config,launches=[];
 apply({react:React,effect:f=>cleanup=f(),agents:{harness:{},register:t=>type=t},host:{serveMcp(){},spawn:async(id,o)=>{
 launches.push(o);let resolve;const exited=new Promise(r=>resolve=r);
 if(o.args.includes('login')){signedIn=true;queueMicrotask(()=>resolve(0));return{end:async()=>{},kill:async()=>resolve(1),exited};}
 if(o.args.includes('stream-json')){
  return{write:async line=>{
   const req=JSON.parse(line);
   o.onStdout(JSON.stringify({type:'control_response',response:{subtype:'success',request_id:req.request_id,response:{models:CLAUDE_MODELS}}})+'\n');
  },end:async()=>resolve(0),kill:async()=>resolve(0),exited};
 }
 return{end:async()=>{o.onStdout(JSON.stringify({loggedIn:signedIn,authMethod:'claude.ai',email:'person@example.test'}));resolve(0);},kill:async()=>resolve(1),exited};
 }}});
 config=type.defaults().config;
 assert.equal(config.model,'','a new Claude agent does not hardcode a rolling alias');
 let ui;const onReadyChange=v=>ready=v;const onChange=v=>{config=v;};
 await act(async()=>{ui=create(React.createElement(type.CreateConfiguration,{config,onChange,onReadyChange}));});
 assert.equal(ready,false);
 const button=ui.root.findAllByType('button').find(x=>text(x)==='Sign in with Claude');
 assert.equal(button.props.className,'buzz-button','a Buzz button');
 await act(async()=>{button.props.onClick();});
 assert.equal(ready,true);assert(launches.find(x=>x.args.includes('--claudeai')));
 assert(launches.every(x=>x.env.ANTHROPIC_API_KEY===null));
 assert.equal(config.model,'claude-opus-5-6','creation pins the exact resolved default model id');
 const model=ui.root.findAllByProps({label:'Model'}).find(n=>n.props.options).findAll(x=>x.props.role==='listbox')[0];
 assert.deepEqual(model.findAll(x=>x.props.role==='option').map(x=>x.props['data-value']),
  ['claude-opus-5-6','claude-fable-5-2','claude-sonnet-5-6','claude-opus-5-5','claude-haiku-4-5-20251001']);
 await act(async()=>{model.findAll(x=>x.props['data-value']==='claude-opus-5-5')[0].props.onClick();});
 assert.equal(config.model,'claude-opus-5-5');assert.equal(config.effort,'');
 // A legacy rolling alias is not accepted as ready until an exact model is chosen.
 await act(async()=>{ui.update(React.createElement(type.CreateConfiguration,{config:{model:'opus'},onChange,onReadyChange}));});
 assert.equal(ready,false);
 await act(async()=>ui.unmount());assert.equal(ready,false);cleanup();
});
