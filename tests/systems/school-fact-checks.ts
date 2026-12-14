import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { schoolGroups } from '../../src/prompt/schools';
import { instantSchoolApplies } from '../../src/systems/shared/instant-schools';
import { methodExamples } from '../../scripts/method-examples.mjs';

export function verifySchoolFacts(label:string,currentTime:string,method: Parameters<typeof calculate>[0],overrides:object,evidence:(data:any)=>string[]){
  test(label+' · '+method,async()=>{
    const base=methodExamples[method];
    const choices=schoolGroups(method).map(({field,options})=>[field,options.map(o=>o.id)
      .filter(id=>method!=='instant'||instantSchoolApplies(base.type,id))] as const);
    const select=(reverse:boolean)=>!choices.length ? {} : ({prompt:{...base.prompt,...Object.fromEntries(choices.map(([key,ids])=>
      [key,reverse?ids.toReversed():ids.slice(0,1)]))}});
    const initial=await calculate(method,{...base,currentTime,...overrides,...select(false)});
    const anchors=evidence(initial.data);
    function check(text:string,profile:string) {
      for(const anchor of anchors) assert.ok(text.includes(anchor),method+'/'+profile+' 缺 '+anchor);
    }
    check(initial.prompt.text,'首排');
    const result=JSON.parse(JSON.stringify(initial));
    const repromptToken=await packRepromptToken(initial);
    for(const promptProfile of ['user','audit','ultra-compact','agent'] as const){
      const source=promptProfile==='audit'||promptProfile==='agent'?{result}:{repromptToken};
      const answer=await reprompt({method,...source,currentTime,question:'请核对原始时刻与各派取证。',...select(true)},{promptProfile});
      check(answer.prompt.text,promptProfile);
    }
  });
}
