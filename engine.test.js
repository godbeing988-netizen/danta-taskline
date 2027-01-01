const E=require('./engine.js');
let pass=0,fail=0;
function ok(name,cond){ if(cond){pass++} else {fail++; console.log('FAIL:',name)} }

const admin={id:'a1',role:'admin'}, owner={id:'o1',role:'owner'};
const headA={id:'h1',role:'head',teamId:'t1'}, headB={id:'h2',role:'head',teamId:'t2'};
const empA={id:'e1',role:'employee',teamId:'t1'}, empA2={id:'e2',role:'employee',teamId:'t1'};
const empB={id:'e3',role:'employee',teamId:'t2'};
const ctx={admins:[admin]};

// canAssign
ok('owner->head', E.canAssign(owner,headA));
ok('owner->employee', E.canAssign(owner,empA));
ok('owner->admin blocked', !E.canAssign(owner,admin));
ok('head->own employee', E.canAssign(headA,empA));
ok('head->other team blocked', !E.canAssign(headA,empB));
ok('head->head blocked', !E.canAssign(headA,headB));
ok('employee->none', !E.canAssign(empA,empA2));
ok('admin->anyone', E.canAssign(admin,empA)&&E.canAssign(admin,owner));

// owner -> head
const t1={id:'t1',assignerId:'o1',assignerRole:'owner',assigneeId:'h1',assigneeRole:'head',ownerId:'o1',headId:'h1',teamId:'t1'};
t1.audience=E.audienceFor(t1,ctx);
ok('o->h visible owner',E.canSee(owner,t1));
ok('o->h visible that head',E.canSee(headA,t1));
ok('o->h hidden other head',!E.canSee(headB,t1));
ok('o->h hidden employees',!E.canSee(empA,t1)&&!E.canSee(empB,t1));
ok('o->h visible admin',E.canSee(admin,t1));

// owner -> employee, toggle OFF
const t2={id:'t2',assignerId:'o1',assignerRole:'owner',assigneeId:'e1',assigneeRole:'employee',ownerId:'o1',headId:'h1',teamId:'t1',showToHead:false};
t2.audience=E.audienceFor(t2,ctx);
ok('o->e off visible employee',E.canSee(empA,t2));
ok('o->e off hidden head',!E.canSee(headA,t2));
ok('o->e off hidden peer',!E.canSee(empA2,t2));

// owner -> employee, toggle ON
const t3={...t2,id:'t3',showToHead:true};
t3.audience=E.audienceFor(t3,ctx);
ok('o->e on visible head',E.canSee(headA,t3));
ok('o->e on hidden other head',!E.canSee(headB,t3));
ok('o->e on hidden peer',!E.canSee(empA2,t3));

// head -> employee
const t4={id:'t4',assignerId:'h1',assignerRole:'head',assigneeId:'e1',assigneeRole:'employee',ownerId:'o1',headId:'h1',teamId:'t1'};
t4.audience=E.audienceFor(t4,ctx);
ok('h->e visible head+emp+owner+admin',E.canSee(headA,t4)&&E.canSee(empA,t4)&&E.canSee(owner,t4)&&E.canSee(admin,t4));
ok('h->e hidden other head',!E.canSee(headB,t4));
ok('h->e hidden peer',!E.canSee(empA2,t4));

// completion
ok('assignee can complete',E.canComplete(empA,t4));
ok('peer cannot complete',!E.canComplete(empA2,t4));
ok('head cannot tick others',!E.canComplete(headA,t4));
const done={...t4,status:'completed'};
ok('completed locks',!E.canComplete(empA,done));

// geo
const site={lat:20.2961,lng:85.8245};
const t5={...t4,id:'t5',onSite:true,site,radius:100};
ok('haversine 0',Math.round(E.haversine(site,site))===0);
ok('haversine 1deg',Math.abs(E.haversine({lat:0,lng:0},{lat:1,lng:0})-111195)<5);
ok('inside 50m',E.canCompleteHere(empA,t5,{lat:20.29655,lng:85.8245}).ok);
ok('outside 1km',!E.canCompleteHere(empA,t5,{lat:20.3051,lng:85.8245}).ok);
ok('no gps blocked',!E.canCompleteHere(empA,t5,null).ok);
ok('non-onsite free',E.checkOnSite({onSite:false},null).ok);

// overdue
const late={...t4,dueAt:'2026-11-01T10:00:00Z'};
ok('overdue true',E.isOverdue(late,'2026-11-27T10:00:00Z'));
ok('overdue alert once',E.overdueAlerts([late],'2026-11-27T10:00:00Z').length===1);
ok('no repeat after notify',E.overdueAlerts([{...late,overdueNotifiedAt:'x'}],'2026-11-27T10:00:00Z').length===0);
ok('completed never overdue',!E.isOverdue({...late,status:'completed'},'2026-11-27T10:00:00Z'));

console.log(`engine tests: ${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
