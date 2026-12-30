const test=require('node:test'),assert=require('node:assert/strict');
const {card,plan,when,summary}=require('../shared/trainer-schedule.js');
const at=(day,hour=19,minute=0)=>new Date(2027,0,day,hour,minute).getTime(); // January 2027, local time
const attempts=list=>list.map(([grade,...when])=>({grade,time:at(...when)}));
const due=(list,exam)=>{const d=new Date(card(attempts(list),{exam,now:0}).due);return [d.getDate(),d.getHours()]};
const level=(...list)=>card(attempts(list),{now:0}).level;
test('успехи подряд отодвигают повтор на 1, 3, 7, 14 и 30 дней',()=>{
  assert.deepEqual(due([[2,1]]),[2,4]);assert.deepEqual(due([[2,1],[2,2]]),[5,4]);assert.deepEqual(due([[2,1],[2,2],[2,5]]),[12,4]);
  const steps=[[2,1],[2,2],[2,5],[2,12],[2,26]];assert.equal(new Date(card(attempts(steps),{now:0}).due).getTime(),new Date(2027,0,56,4).getTime());
  assert.deepEqual([1,2,3,4,5].map(n=>level(...steps.slice(0,n))),[2,3,4,5,5]);
});
test('за один день засчитывается один успех, вечер после полуночи остаётся тем же днём',()=>{
  assert.equal(level([2,1,10],[2,1,15],[2,1,23]),2);assert.deepEqual(due([[2,1,10],[2,1,23],[2,2,1]]),[2,4]);
  assert.equal(level([2,1,20],[2,2,9]),3,'срок считается по дням, а не по минутам');
});
test('ответ раньше срока ничего не меняет, а промах начинает счёт заново',()=>{
  assert.deepEqual(due([[2,1],[2,2],[2,4]]),[5,4]);
  for(const grade of [0,1]){
    const failed=card(attempts([[2,1],[2,2],[grade,5]]),{now:at(5,19,10)});
    assert.deepEqual([failed.level,failed.streak,failed.due,failed.ready],[grade,0,at(5,19,15),false]);
    assert.deepEqual(due([[2,1],[2,2],[grade,5],[2,5,20]]),[6,4]);
  }
});
test('последний повтор приходится не позже дня перед экзаменом',()=>{
  assert.deepEqual(due([[2,1],[2,2],[2,5]],'2027-01-10'),[9,4]);assert.deepEqual(due([[2,8]],'2027-01-10'),[9,4]);
  assert.deepEqual(due([[2,1],[2,2],[2,9]],'2027-01-10'),[16,4],'накануне экзамена до него уже ничего не назначается');
  for(const exam of [undefined,'','2027-13-45'])assert.deepEqual(due([[2,1],[2,2],[2,5]],exam),[12,4]);
});
const make=(id,topic,cost,list=[],kind='problem')=>({id,topic,kind,cost,attempts:attempts(list)});
const ids=(cards,minutes,day=5,exam='2027-01-20')=>plan(cards,{exam,minutes,now:at(day)}).queue.map(c=>c.id).join(' ');
test('сначала неудачные, затем новые и повторы 2 к 1, в конце закреплённые',()=>{
  const steady=make('steady','S',4,[[2,-20],[2,-19],[2,-16]]);
  const cards=[steady,make('n1','A',4),make('n2','B',4),make('n3','C',4),make('n4','D',4),make('r1','E',4,[[2,3]]),make('r2','F',4,[[1,4]]),make('fail','G',4,[[0,4]])];
  assert.equal(ids(cards.slice(1),100),'fail n1 r1 n2 n3 r2 n4');
  assert.equal(ids(cards,100),'fail n1 n2 n3 n4 r1 r2 steady','прежние повторы входят в счёт');
  assert.equal(ids(cards,4),'fail');
  assert.equal(ids(cards,100,19),'fail r1 r2 steady n1 n2 n3 n4','накануне экзамена новые последними');
});
test('новые карточки берутся по одной из каждой темы, теория чередуется с задачами',()=>{
  const cards=[...['A1','A2','A3','B1','B2','C1'].map(id=>make(id,id[0],12)),...['T1','T2','T3','U1'].map(id=>make(id,id[0],4,[],'theory'))];
  assert.equal(ids(cards,1000),'A1 T1 B1 U1 C1 T2 A2 T3 B2 A3');
  cards[0].attempts=attempts([[2,4,8]]);cards[1].attempts=attempts([[2,4,9]]);
  assert.equal(ids(cards.map(c=>c.id==='A1'||c.id==='A2'?{...c,attempts:attempts([[2,5,8]])}:c),1000).split(' ').slice(0,4).join(' '),'T1 U1 B1 T2','открытые вручную карточки учтены');
});
test('повторы одной темы не идут подряд, если есть выбор',()=>{
  assert.equal(ids([make('a1','A',4,[[2,1]]),make('a2','A',4,[[2,1,20]]),make('b1','B',4,[[2,2]])],100),'a1 b1 a2');
});
test('минуты на сегодня уменьшаются на сделанное, темп считает только непройденное',()=>{
  const cards=[make('done','A',12,[[2,5,9]]),make('x','B',12),make('y','C',12),make('z','D',8)];
  const today=plan(cards,{exam:'2027-01-09',minutes:30,now:at(5)});
  assert.deepEqual([today.queue.map(c=>c.id),today.spent,today.left,today.pace],[['x'],12,4,8]);
  assert.equal(summary(today,30),'До экзамена: 4 дн. Сегодня сделано 12 из 30 мин. Чтобы пройти все карточки хотя бы раз, нужно около 8 мин в день.');
  assert.equal(plan(cards,{exam:'2027-01-05',minutes:30,now:at(5)}).pace,0);assert.equal(plan(cards,{minutes:30,now:at(5)}).pace,0);
});
test('срок показан днём, а после промаха временем',()=>{
  const text=(list,now)=>when(card(attempts(list),{now}),now);
  assert.equal(text([[2,1]],at(1)),'повтор 2 января');assert.equal(text([[0,1]],at(1)),'повтор в 19:15');assert.equal(text([[2,1]],at(2)),'пора повторить');
});
