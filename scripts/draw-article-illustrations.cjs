'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');

const palettes = {
  lagoon: ['#142e3f', '#246b73', '#75aaa6', '#f4d8a4', '#df7958'],
  plum: ['#2d253f', '#794b6c', '#c77b79', '#ffe1b3', '#e4a048'],
  indigo: ['#1b2b50', '#3c5791', '#859dc3', '#f8e4ba', '#e88266'],
  clay: ['#462b38', '#ab534c', '#db8e70', '#ffe5ae', '#87a899'],
  forest: ['#20392f', '#4b755f', '#96a974', '#f3ddb0', '#e2885e'],
  amber: ['#422e31', '#9c634d', '#d2a266', '#ffe4ad', '#71918c'],
  ice: ['#172f46', '#396d87', '#96bdc7', '#f7ecdb', '#e6a367']
};

const rect = (x,y,w,h,fill,r=0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;
const ellipse = (x,y,rx,ry,fill) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}"/>`;
const line = (d,stroke,w=3) => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const cut = (d,fill) => `<path d="${d}" fill="${fill}"/>`;
const group = (s,transform) => `<g transform="${transform}">${s}</g>`;
const repeat = (count,fn) => Array.from({length:count},(_,i)=>fn(i)).join('');

function motifs([ink,mid,light,paper,accent]) {
  const fine = (d,f=ink,w=3) => line(d,f,w);
  const card = (x,y,r) => group(rect(-31,-41,62,82,paper,4)+repeat(4,i=>fine(`M-20 ${-22+i*12}h${i===3?25:40}`,mid,2)),`translate(${x} ${y}) rotate(${r})`);
  const house = (x,y,w,h) => rect(x,y,w,h,paper)+cut(`M${x-6} ${y}l${w/2+6} -32 ${w/2+6} 32Z`,accent)+repeat(3,i=>rect(x+7+i*(w-10)/3,y+12,7,16,mid,3));
  const dome = (x,y,s,color) => group(rect(-19,0,38,44,paper)+cut('M-25 2Q-34 -11 -17 -28Q-4 -41 0 -54Q4 -41 17 -28Q34 -11 25 2Z',color)+fine('M0 -54V-69M-6 -62H6',paper,3)+rect(-5,17,10,19,mid,4),`translate(${x} ${y}) scale(${s})`);
  const pine = (x,y,s) => group(cut('M0 -64L-18 -26H-11L-26 -7H-14L-31 9H-4V26H4V9H31L14 -7H26L11 -26H18Z',ink),`translate(${x} ${y}) scale(${s})`);
  const dot = (x,y,r=4) => ellipse(x,y,r,r,accent);
  const letters = ['M-9 -11L0 2M8 -11L-3 11H-7','M-7 11V-11H8','M-10 10Q-4 3 -4 -11H7V10M-13 15V10H11V15','M-9 11L0 -11 9 11M-5 3H5','M-7 11V-11H1Q12 -11 9 -3Q7 1 -7 1'];
  return {
    book: cut('M0 43Q-28 15 -76 24V-40Q-31 -53 0 -26Q31 -53 76 -40V24Q28 15 0 43Z',paper)+fine('M0 -26V42 M-62 -26Q-33 -30 -13 -13 M-62 -12Q-33 -15 -13 1 M13 -13Q33 -30 62 -26 M13 1Q33 -15 62 -12',mid),
    documents: card(-38,-6,-16)+card(35,-7,14)+card(2,14,-3),
    envelope: rect(-62,-37,124,74,paper,5)+fine('M-60 -32L0 9L60 -32 M-61 34L-18 -2 M61 34L18 -2',mid)+dot(0,8,11),
    calendar: rect(-58,-50,116,95,paper,6)+rect(-58,-50,116,24,accent,5)+fine('M-31 -59v16 M31 -59v16',paper,5)+repeat(15,i=>ellipse(-33+i%5*17,-12+Math.floor(i/5)*17,3.8,3.8,i===7?accent:mid)),
    globe: ellipse(0,0,51,51,paper)+fine('M-48 0H48 M-40 -26Q0 -14 40 -26 M-40 26Q0 14 40 26 M0 -50C-39 -30 -39 30 0 50 M0 -50C39 -30 39 30 0 50 M0 -50V50',mid),
    film: rect(-67,-32,134,64,ink,4)+repeat(7,i=>rect(-60+i*18,-26,10,6,paper,1)+rect(-60+i*18,20,10,6,paper,1))+repeat(3,i=>rect(-57+i*39,-14,35,28,i===1?accent:light,2)),
    spotlight: cut('M-8 -57H8L69 45H-69Z',accent)+ellipse(0,46,71,13,paper)+ellipse(0,-57,10,6,paper),
    chart: fine('M-63 -48V43H65',paper,4)+rect(-53,9,23,30,light)+rect(-17,-8,23,47,light)+rect(19,-22,23,61,paper)+fine('M-53 -4L-23 -17 0 -14 34 -43 60 -49',accent,5)+dot(34,-43),
    coins: repeat(6,i=>ellipse(-30,34-i*9,39,12,i%2?accent:paper))+repeat(4,i=>ellipse(31,35-i*9,37,11,i%2?paper:accent))+fine('M-47 -10q17 -6 33 0 M18 8q12 -4 25 0',mid,2),
    phone: rect(-30,-58,60,116,ink,9)+rect(-24,-49,48,93,paper,4)+repeat(25,i=>((i*13+i%4)%7<4?rect(-18+i%5*8,-23+Math.floor(i/5)*8,6,6,mid):''))+dot(0,50,3),
    atom: repeat(3,i=>group(`<ellipse cx="0" cy="0" rx="66" ry="24" fill="none" stroke="${paper}" stroke-width="4"/>`+dot(52,13),`rotate(${i*60})`))+dot(0,0,8),
    glass: cut('M-44 -52H39L68 38H-19Z',paper)+cut('M-19 38H68L53 54H-34Z',accent)+cut('M-44 -52L-19 38L-34 54L-59 -36Z',light)+fine('M-34 -41H32L53 23 M-12 30H52',mid,3),
    plant: fine('M0 48V-47 M0 4Q-9 -16 -37 -30 M0 23Q12 1 36 -7',paper,4)+cut('M0 -28Q-21 -48 7 -59Q24 -41 0 -28 M-6 -7Q-44 -4 -52 -37Q-12 -43 -6 -7 M6 16Q17 -20 53 -16Q49 15 6 16',light)+cut('M-22 26H22L15 54H-15Z',accent),
    stars: repeat(9,i=>{const x=-57+i*14,y=Math.sin(i*2.7)*44;return fine(`M${x-6} ${y}h12 M${x} ${y-6}v12`,i%2?paper:accent,2);}),
    map: cut('M-67 -38L-23 -49 22 -33 67 -46V36L22 49 -23 34 -67 47Z',paper)+fine('M-23 -49V34 M22 -33V49',light,3)+fine('M-57 15Q-40 -34 -13 -10T32 1T54 -17',mid,5)+dot(-56,15,7)+dot(54,-17,7),
    compass: ellipse(0,0,51,51,paper)+ellipse(0,0,44,44,light)+group(cut('M0 -37L12 3 0 37 -12 -3Z',ink)+cut('M0 -37L12 3 0 8 -12 -3Z',accent),'rotate(26)')+ellipse(0,0,4,4,paper),
    mount: cut('M-91 46L-40 -28 -15 3 26 -61 91 46Z',light)+cut('M-91 46L-40 -28 -36 32 -15 3 26 -61 38 11 91 46Z',mid)+cut('M4 -25L26 -61 50 -21 29 -30 21 -20 16 -29Z',paper),
    volcano: cut('M-92 45Q-49 14 -25 -21L-9 -29H15L29 -16Q59 28 91 45Z',light)+cut('M-91 45Q-50 13 -25 -21L-9 -29H15L-3 -5 -21 6 -29 30 -47 45Z',ink)+fine('M-8 -39Q-26 -54 -14 -64 M4 -39Q24 -49 12 -60',paper,4),
    water: cut('M-104 14Q-58 1 -18 13T52 10Q79 5 102 11V44H-104Z',light)+repeat(5,i=>fine(`M${-80+i*9} ${22+i*5}q16 -5 33 0t35 0t35 0`,i%2?mid:paper,2)),
    island: cut('M-90 32Q-55 13 -38 4Q-22 -15 -3 -12Q9 -37 32 -17Q45 -18 54 3Q67 7 87 32Z',ink)+fine('M-93 39q19 5 36 0m18 4q26 5 48 -1m18 1q26 3 50 -3',paper,3),
    trees: pine(-42,14,.62)+pine(38,9,.78)+pine(0,16,1.08),
    towers: dome(-56,15,.7,light)+dome(57,17,.67,accent)+dome(0,2,1.06,accent)+rect(-87,45,174,10,ink,3),
    wood: house(-64,8,44,44)+house(19,5,45,47)+dome(0,5,.9,mid)+dome(37,-8,.42,light)+dome(-35,-5,.43,accent),
    whitechurch: rect(-64,9,128,45,paper)+dome(-40,3,.52,accent)+dome(0,-6,.90,light)+dome(40,3,.52,accent)+repeat(5,i=>rect(-54+i*23,36,8,18,mid,4)),
    mosque: rect(-49,15,98,36,paper)+cut('M-49 21Q-47 -1 0 -35Q47 -1 49 21Z',light)+repeat(2,i=>{const x=i*120-60;return rect(x-5,-35,10,85,paper)+cut(`M${x-8} -35l8 -20 8 20Z`,accent);})+rect(-12,23,24,28,ink,10),
    fortress: cut('M-77 -40h12v11h10v-11h12v16h86v-16h12v11h10v-11h12v88H-77Z',paper)+repeat(5,i=>rect(-36+i*15,-11,6,12,mid,2))+rect(-13,15,26,34,mid,12),
    city: house(-78,3,44,54)+house(-24,-23,54,80)+house(42,8,39,49)+fine('M-85 58H88',paper,4),
    bridge: cut('M-95 34Q0 -44 95 34L95 45Q0 -22 -95 45Z',paper)+repeat(9,i=>rect(-81+i*19,3+Math.pow((i-4)/2,2)*5,4,20,accent))+fine('M-97 46H97',paper,2),
    tower: fine('M-56 59Q-12 8 -13 -64 M56 59Q12 8 13 -64 M-56 59Q20 9 13 -64 M56 59Q-20 9 -13 -64 M-40 39H40M-29 21H29 M-23 4H23 M-16 -23H16 M-13 -44H13M-13 -64H13',paper,4),
    train: rect(-68,-33,136,68,paper,20)+rect(-55,-22,70,30,mid,8)+rect(24,-22,31,30,mid,8)+repeat(2,i=>dot(-47+i*93,22,6))+fine('M-45 35L-62 52M45 35L62 52M-60 49H60',paper,5),
    headphones: fine('M-54 9V-8A54 54 0 0154 -8V9',paper,8)+rect(-60,-2,25,48,accent,9)+rect(35,-2,25,48,accent,9),
    vinyl: ellipse(0,0,55,55,ink)+repeat(5,i=>`<circle r="${22+i*6}" stroke="${light}" fill="none" opacity=".55"/>`)+ellipse(0,0,16,16,accent)+ellipse(0,0,4,4,paper),
    music: fine('M-25 31V-37L38 -52V15 M-25 -22L38 -37',paper,7)+ellipse(-39,33,18,13,accent)+ellipse(24,18,18,13,accent),
    mic: rect(-17,-56,34,73,paper,17)+repeat(4,i=>fine(`M-9 ${-43+i*11}H9`,mid,2))+fine('M-32 -11v12a32 32 0 0064 0v-12 M0 34V51 M-23 51H23',accent,5),
    waveform: repeat(17,i=>{const h=10+Math.abs(Math.sin(i*1.6)*Math.sin(i*.22))*70;return rect(-79+i*9,-h/2,4,h,i%3?paper:accent,2);}),
    guitar: group(cut('M-14 -59H14L9 -21Q38 -12 47 21Q53 49 29 59Q18 64 0 65Q-18 64 -29 59Q-53 49 -47 21Q-38 -12 -9 -21Z',accent)+ellipse(0,23,11,11,ink)+fine('M-5 -54V53 M0 -54V53 M5 -54V53',paper,1.5),'rotate(25)'),
    balalaika: group(cut('M-7 -67H8V-6L62 44Q63 52 54 53H-54Q-63 52 -62 44L-7 -6Z',accent)+ellipse(0,27,11,11,ink)+fine('M-4 -64V42 M0 -64V42 M4 -64V42',paper,1.5),'rotate(-19)'),
    shoes: group(cut('M-57 22Q-27 21 -13 -15L7 -9Q8 16 26 19Q56 24 61 39V46H-56Z',paper)+fine('M-57 46H62 M-25 21L2 25 M-20 11L7 15',accent,4),'rotate(-15)'),
    skate: group(cut('M-39 14L-32 -48H8L18 3Q27 13 55 18L60 35H-42Z',paper)+fine('M-37 34V47 M43 35V47 M-61 47H52Q68 47 67 36 M-25 -29H8 M-26 -17H10 M-26 -5H11',accent,4),'rotate(-9)'),
    ribbon: cut('M-26 -12L-11 0 -28 54 -38 39 -56 42Z M26 -12L11 0 28 54 38 39 56 42Z',light)+ellipse(0,-17,36,36,accent)+ellipse(0,-17,26,26,paper)+fine('M-12 -17l8 8 17 -17',mid,5),
    bowl: ellipse(0,8,61,23,paper)+cut('M-61 8Q-50 49 0 52Q50 49 61 8Q43 30 0 30Q-43 30 -61 8Z',paper)+ellipse(0,6,52,15,accent)+fine('M-20 -17q-13 -10 0 -26 M4 -17q-13 -10 0 -26 M23 -17q-13 -10 0 -26',paper,3)+repeat(6,i=>ellipse(-27+i*10,8-Math.sin(i)*6,3,2,light)),
    pancakes: repeat(7,i=>ellipse(0,36-i*8,59,16,i%2?paper:accent))+ellipse(0,-12,56,14,accent)+fine('M-41 -11q31 -13 60 0 M-29 0q28 -8 48 -5',paper,2)+repeat(4,i=>ellipse(13+i*7,-19+Math.sin(i)*4,4,4,ink)),
    dumplings: repeat(6,i=>group(cut('M-22 2Q-13 -21 0 -15Q15 -20 22 2Q10 19 0 12Q-14 17 -22 2Z',paper)+fine('M-16 1Q0 11 16 0',mid,2),`translate(${-49+i%3*49} ${Math.floor(i/3)*36-20}) rotate(${i*13-30})`)),
    samovar: ellipse(0,5,39,39,accent)+fine('M-29 -17Q-63 -16 -54 8Q-49 18 -33 17 M29 -17Q63 -16 54 8Q49 18 33 17 M16 19H42Q49 19 49 28M40 11V25',paper,6)+rect(-24,-37,48,9,paper,4)+rect(-12,-47,24,10,accent,3)+rect(-16,40,32,12,accent,2)+rect(-27,49,54,8,paper,2),
    dance: group(cut('M-64 9Q-34 25 -17 9L11 -31L37 -21L31 8Q38 18 62 22Q76 25 74 35H20Q5 35 -7 33L-7 54H-17L-23 27Q-47 20 -64 20Z',paper)+fine('M-12 3L19 11 M6 -20L31 -9',accent,3),'rotate(-12)'),
    salt: group(rect(-23,-32,46,80,paper,9)+rect(-23,-38,46,21,light,6)+repeat(4,i=>ellipse(-15+i*10,-30,2,2,ink))+fine('M-13 30H13',accent,3),'rotate(-27)'),
    fruit: ellipse(-20,17,28,27,accent)+ellipse(27,14,26,26,paper)+fine('M-20 -7q5 -16 0 -23 M28 -8q-8 -17 -4 -25',ink,4)+cut('M-20 -16q10 -22 27 -9q-10 13 -27 9 M26 -20q-19 -5 -24 -20q19 -1 24 20',light),
    frame: group(rect(-59,-43,118,86,paper,3)+rect(-48,-32,96,64,mid)+ellipse(21,-13,9,9,accent)+cut('M-48 22l27 -36 24 26 14 -17 31 34v3h-96Z',light),'rotate(-8)'),
    doors: rect(-53,-49,106,100,paper)+repeat(3,i=>rect(-42+i*30,-29,23,65,light,10))+fine('M-63 51H63 M-61 -49H61',accent,5),
    chairs: repeat(2,i=>group(rect(-22,-45,43,38,paper,8)+rect(-25,7,49,11,accent,3)+fine('M-17 12V47 M18 12V47 M-17 -11V8 M18 -11V8',paper,5),`translate(${i*67-34} 0) rotate(${i*14-7})`)),
    lamp: cut('M-13 -50H13L44 -1H-44Z',paper)+ellipse(0,-1,42,6,accent)+fine('M0 5V48 M-28 48H28',paper,5),
    pencil: group(rect(-6,-46,12,82,accent,2)+cut('M-6 36H6L0 53Z',paper)+rect(-6,-54,12,9,paper,2),'rotate(25)'),
    wrench: group(cut('M-9 -23Q-32 -39 -16 -58L-8 -39H8L16 -58Q32 -39 9 -23V42Q9 55 0 55Q-9 55 -9 42Z',paper)+ellipse(0,43,4,4,mid),'rotate(28)'),
    clock: ellipse(0,0,52,52,paper)+repeat(12,i=>group(rect(-2,-45,4,7,mid,2),`rotate(${i*30})`))+fine('M0 -27V0L21 11',ink,5)+dot(0,0,5),
    candle: rect(-13,-3,26,55,paper,4)+cut('M0 -46Q19 -21 0 -11Q-19 -21 0 -46Z',accent)+fine('M0 -10v10',ink,2),
    chess: cut('M-30 47H30V36L19 27L14 0L28 -18V-37H16V-24H7V-37H-7V-24H-16V-37H-28V-18L-14 0L-19 27L-30 36Z',paper)+fine('M-16 5H16 M-25 37H25',mid,3),
    board: cut('M-49 -36H42L58 42H-65Z',paper)+repeat(16,i=>{const j=i%4,k=Math.floor(i/4);return (j+k)%2?cut(`M${-49+j*22-k*4} ${-36+k*19}h23l3 19h-24Z`,ink):'';})+ellipse(-23,13,10,6,accent)+ellipse(18,-16,10,6,light),
    blocks: repeat(8,i=>{const positions=[[-36,22],[-13,22],[10,22],[10,-1],[33,-1],[33,-24],[-36,-24],[-13,-24]];return rect(...positions[i],20,20,[paper,accent,light][Math.floor(i/3)],2);}),
    fog: repeat(6,i=>fine(`M${-84+i*3} ${-15+i*11}q18 -8 36 0t36 0t36 0t36 0`,paper,5-i*.45)),
    clay: ellipse(-34,17,39,29,accent)+ellipse(24,14,35,31,light)+ellipse(10,-16,24,20,paper)+fine('M-56 4q15 -12 31 -4 M35 0q13 6 14 15',mid,2),
    speech: cut('M-69 -20Q-69 -48 -28 -48T13 -20Q13 7 -23 8L-40 22V7Q-69 4 -69 -20Z',paper)+cut('M-9 13Q-9 -13 33 -13T75 13Q75 34 47 38V52L25 39Q-9 37 -9 13Z',accent)+repeat(3,i=>ellipse(-46+i*16,-20,3,3,mid)+ellipse(18+i*16,13,3,3,paper)),
    steps: cut('M-69 47V23H-39V6H-8V-13H22V-32H64V47Z',paper)+fine('M-52 8L29 -49H64 M46 -59L64 -49 48 -39',accent,5),
    boat: cut('M-65 24H62L45 42H-44Z',paper)+rect(-27,4,43,20,accent,2)+rect(-21,9,10,9,ink,1)+rect(-5,9,10,9,ink,1)+fine('M-11 4V-29M-11 -24H17l-7 12H-11',paper,3),
    geyser: ellipse(0,36,49,10,light)+ellipse(0,33,27,5,ink)+fine('M0 29Q-17 1 -11 -23 M6 28Q24 9 23 -16 M-7 27Q-33 10 -37 -5 M10 23Q36 12 41 2',paper,5)+dot(-18,-31)+dot(20,-26)+dot(-35,-16),
    rapids: cut('M-95 29Q-47 -4 -1 1Q44 10 92 -16L94 43Q53 58 -8 42Q-51 26 -95 52Z',light)+fine('M-78 35Q-38 9 3 19T78 13 M-52 36Q-25 22 17 30',paper,3),
    cascade: rect(-65,-32,130,38,paper,3)+cut('M-71 -33L-40 -46H40L71 -33Z',accent)+repeat(9,i=>rect(-54+i*13,-25,6,16,mid,2))+cut('M-45 6H45V15H54V28H69V40H-69V28H-54V15H-45Z',light)+fine('M-24 34C-25 7 -39 -1 -43 25 M0 37C-20 -9 20 -9 0 37 M24 34C25 7 39 -1 43 25',paper,3),
    gondola: fine('M-73 -32L73 -56 M4 -44V-20 L-13 -8 M4 -20L21 -8',paper,4)+rect(-31,-10,64,50,accent,10)+rect(-24,-3,49,23,light,4)+fine('M0 -3V21M-21 27H23',ink,3),
    skis: group(repeat(2,i=>cut(`M${-17+i*20} -51q8 -11 11 1v91q-5 9 -11 1Z`,i?accent:paper)+rect(-17+i*20,-1,11,12,mid,2))+fine('M-36 -36L33 48M34 -36L-33 48',paper,3),'rotate(-18)'),
    pillars: cut('M-76 44L-65 -3 -48 -12 -42 10 -34 -29 -19 -44 -3 -34 4 12 16 -42 32 -55 46 -37 50 -11 67 -21 78 -4 88 44Z',paper)+cut('M-76 44L-65 -3 -48 -12 -54 22 -42 44M-34 -29L-19 -44 -18 13 -25 44H-40Z M16 -42L32 -55 29 -15 21 3 21 44H5Z M50 -11L67 -21 61 11 68 44H49Z',mid),
    cape: cut('M-101 28L-83 -1 -63 -12 -31 -39 -12 -34 2 -23 24 -22 31 5 54 28Z',light)+cut('M-83 -1L-63 -12 -31 -39 -46 -3 -51 28H-101Z',mid)+fine('M-91 35H81 M-58 45H102 M-14 54H60',paper,3),
    belfry: rect(-52,10,106,38,paper)+cut('M-61 11L-28 -10 1 11Z',accent)+cut('M-14 10V-27H-6Q-4 -46 13 -46Q30 -46 32 -27H42V10Z',paper)+rect(2,-28,21,30,mid,9)+ellipse(12,-10,7,9,accent)+fine('M13 -47V-58M7 -54H19',paper,3),
    test: rect(-48,-48,96,98,paper,7)+fine('M-28 1L-7 20 29 -23',mid,10)+dot(42,-42,10),
    letters: repeat(6,i=>{const col=i%3,row=Math.floor(i/3);return group(rect(-26,-23,52,46,i%2?paper:light,4)+fine(letters[i===5?3:i],ink,4),`translate(${(col-1)*63} ${row*55-27}) rotate(${(i%3-1)*7})`);})
  };
}

const scenes = {
  'china-education': ['lagoon','book','globe','Книга и глобус','A book and a globe'],
  'india-moscow-dialogue': ['plum','envelope','globe','Конверт и глобус','An envelope and a globe'],
  'vietnam-cultural-days': ['clay','spotlight','music','Сцена в луче прожектора и музыкальные ноты','A spotlight on a stage and musical notes'],
  'key-rate-october': ['indigo','chart','coins','График и стопки монет','A chart and stacks of coins'],
  'mmoma-art-night': ['plum','frame','spotlight','Картинная рама и театральный прожектор','A framed picture and a theatrical spotlight'],
  'sfu-glass': ['forest','glass','plant','Пластина цветного стекла и росток','A pane of colored glass and a seedling'],
  'family-of-families': ['clay','city','speech','Соседние дома и облачка реплик','Neighboring houses and speech bubbles'],
  'hermitage-volunteers': ['forest','doors','ribbon','Музейные двери и значок с галочкой','Museum doors and a check-mark badge'],
  'geographic-dictation': ['lagoon','map','pencil','Складная карта и карандаш','A folded map and a pencil'],
  'tango-evening': ['plum','vinyl','dance','Грампластинка и танцевальная обувь','A vinyl record and a dance shoe'],
  'jazz-listening-party': ['amber','vinyl','music','Грампластинка и музыкальные ноты','A vinyl record and musical notes'],
  'moscow-blues-night': ['indigo','guitar','spotlight','Гитара в луче прожектора','A guitar and a spotlight'],
  'moscow-in-painting': ['clay','city','frame','Улица со старыми домами и картинная рама','An old city street and a framed picture'],
  'tretyakov-first-visit': ['amber','frame','doors','Картина в раме и арочные двери галереи','A framed picture and arched gallery doors'],
  'balalaika-beyond-meme': ['clay','balalaika','music','Балалайка и музыкальные ноты','A balalaika and musical notes'],
  'zgirovskaya-language': ['ice','letters','book','Карточки с русскими буквами и книга','Russian letter tiles and a book'],
  'petrova-museum': ['plum','documents','frame','Листы с заметками и музейная рама','Notes and a framed museum picture'],
  'lyubimova-museum-exchange': ['lagoon','doors','globe','Залы музея и глобус','Museum doors and a globe'],
  'inflation-explained': ['amber','coins','chart','Стопки монет и линия графика','Stacks of coins and a line chart'],
  'sbp-everyday': ['lagoon','phone','coins','Телефон с условным кодом и монеты','A phone with a decorative code and coins'],
  'digital-ruble-start': ['indigo','phone','steps','Телефон и ступени со стрелкой','A phone and steps with an arrow'],
  'kizhi-wood': ['forest','wood','trees','Деревянные главы и деревья','Wooden domes and trees'],
  'sergius-lavra': ['indigo','whitechurch','towers','Светлые стены и храмовые главы','Light-colored church walls and domes'],
  'christmas-calendar': ['indigo','calendar','candle','Календарь и рождественская свеча','A calendar and a candle'],
  'russian-rainbow': ['ice','letters','', 'Карточки с буквами У, Г, Д, А, Р, А','Tiles with the Russian letters У, Г, Д, А, Р, А'],
  'pushkin-online': ['ice','phone','book','Телефон и раскрытая книга','A phone and an open book'],
  'polite-russian': ['plum','envelope','pencil','Конверт и карандаш для письма','An envelope and a pencil'],
  'science-day-calendar': ['lagoon','calendar','atom','Календарь и орбиты частиц','A calendar and particle orbits'],
  'bookfair-december': ['clay','book','calendar','Раскрытая книга и календарь','An open book and a calendar'],
  'arbat-composers': ['amber','city','music','Городские дома и музыкальные ноты','City houses and musical notes'],
  'ariadna-applied': ['lagoon','atom','glass','Орбиты частиц и пластина материала','Particle orbits and a slab of material'],
  'nica-commissioning': ['indigo','atom','wrench','Орбиты частиц и гаечный ключ','Particle orbits and a wrench'],
  'space-radiobiology': ['indigo','stars','plant','Звёзды и росток','Stars and a seedling'],
  'daily-movement': ['forest','shoes','steps','Кроссовок и ступени','A trainer and stairs'],
  'varied-diet': ['forest','fruit','bowl','Фрукты и миска горячей еды','Fruit and a bowl of hot food'],
  'salt-awareness': ['ice','salt','bowl','Солонка рядом с миской','A salt shaker beside a bowl'],
  'blini-regional': ['amber','pancakes','fruit','Стопка блинов с ягодами и фруктами','A stack of blini with berries and fruit'],
  'pelmeni-history': ['clay','dumplings','bowl','Пельмени и миска','Pelmeni dumplings and a bowl'],
  'samovar-table': ['amber','samovar','chairs','Самовар и стулья','A samovar and chairs'],
  'baikal-reading': ['ice','book','water','Раскрытая книга рядом с водой','An open book beside water'],
  'kazan-dialogue': ['lagoon','mosque','towers','Купола и минареты в условном архитектурном пейзаже','Domes and minarets in a stylized architectural scene'],
  'vladimir-suzdal': ['amber','whitechurch','trees','Белокаменный храм среди деревьев','A white-stone church among trees'],
  'travel-top10-moscow': ['clay','towers','city','Условные храмовые главы и городская застройка Москвы','Stylized domes and city buildings suggesting Moscow'],
  'travel-top10-moscow-detail': ['plum','city','bridge','Схематичный городской мост на фоне домов','A stylized city bridge in front of houses'],
  'travel-top10-saint-petersburg': ['ice','bridge','city','Мост и городские фасады у воды','A bridge and waterside city buildings'],
  'travel-top10-saint-petersburg-detail': ['lagoon','city','water','Ряд домов на городской набережной','A row of houses along an embankment'],
  'travel-top10-kazan': ['lagoon','mosque','fortress','Условный силуэт мечети у крепостных стен','A stylized mosque beside fortress walls'],
  'travel-top10-kazan-detail': ['plum','towers','mosque','Храмовые главы рядом с минаретами','Church domes beside minarets'],
  'travel-top10-vladimir-suzdal': ['amber','whitechurch','water','Светлый храм у реки','A light-colored church by a river'],
  'travel-top10-vladimir-suzdal-detail': ['forest','fortress','whitechurch','Каменная ограда и храм','A stone wall and a church'],
  'travel-top10-karelia-kizhi': ['forest','wood','water','Силуэт деревянного ансамбля у озера','A wooden architectural ensemble by a lake'],
  'travel-top10-karelia-kizhi-detail': ['amber','wood','trees','Деревянные здания на фоне деревьев','Wooden buildings against trees'],
  'travel-top10-solovki': ['ice','island','fortress','Остров и крепость на фоне северного неба','An island and a fortress under a northern sky'],
  'travel-top10-solovki-detail': ['lagoon','fortress','water','Крепостные стены у воды','Fortress walls by water'],
  'travel-top10-baikal': ['lagoon','water','mount','Озеро у горного берега','A lake below a mountainous shore'],
  'travel-top10-baikal-detail': ['ice','island','water','Каменистый остров в озере','A rocky island in a lake'],
  'travel-top10-altai': ['forest','mount','trees','Горная долина с хвойными деревьями','A mountain valley with conifers'],
  'travel-top10-altai-detail': ['lagoon','water','trees','Озеро с хвойным лесом на берегу','A lake with conifers along the shore'],
  'travel-top10-kamchatka': ['clay','volcano','mount','Вулкан и горный склон','A volcano and a mountain slope'],
  'travel-top10-kamchatka-detail': ['indigo','volcano','water','Вулканический склон над водой','A volcanic slope above water'],
  'travel-top10-derbent': ['amber','fortress','water','Крепостные стены у моря','Fortress walls near the sea'],
  'travel-top10-derbent-detail': ['clay','city','fortress','Городские дома у крепости','City houses near a fortress'],
  'historical-figures-editorial-ten': ['plum','documents','clock','Архивные листы и часы','Archival pages and a clock'],
  'education-learning-paths': ['forest','steps','book','Ступени и раскрытая книга','Steps and an open book'],
  'podcasts-listening-russia': ['lagoon','headphones','waveform','Наушники и звуковая волна','Headphones and an audio waveform'],
  'sports-gto-first-orientation': ['clay','ribbon','shoes','Спортивный значок и кроссовок','A sports badge and a trainer'],
  'family-museum-shared-discovery': ['amber','frame','map','Картина и карта музейного маршрута','A framed picture and a museum route map'],
  'gatherings-library-club-first-visit': ['forest','book','chairs','Раскрытая книга и стулья для встречи','An open book and chairs for a meeting'],
  'dating-museum-conversation': ['plum','speech','frame','Облачка реплик рядом с картиной','Speech bubbles beside a framed picture'],
  'cartoons-three-classics-listening': ['clay','film','music','Киноплёнка и музыкальные ноты','Film and musical notes'],
  'games-chess-checkmate-stalemate': ['indigo','chess','board','Шахматная ладья и клетчатая доска','A chess rook and a checked board'],
  'games-russian-draughts-captures': ['forest','board','steps','Шашечная доска и стрелка через ступени','A draughts board and an arrow above steps'],
  'games-tetris-moscow-origins': ['indigo','blocks','city','Цветные блоки и городской силуэт','Colored blocks and a city silhouette'],
  'historical-figures-shukhov-engineer': ['ice','tower','wrench','Гиперболоидная башня и гаечный ключ','A hyperboloid tower and a wrench'],
  'historical-figures-kollontai-diplomacy': ['plum','documents','envelope','Архивные листы и дипломатическая почта','Archival pages and diplomatic mail'],
  'sports-orienteering-route-choice': ['forest','compass','map','Компас и карта с маршрутом','A compass and a route map'],
  'sports-figure-skating-protocol': ['ice','skate','documents','Фигурный конёк и листы протокола','A figure skate and sheets of scores'],
  'family-recording-oral-history': ['amber','mic','documents','Микрофон и листы с заметками','A microphone and written notes'],
  'family-reading-together': ['amber','book','lamp','Раскрытая книга под настольной лампой','An open book under a desk lamp'],
  'gatherings-urban-sketching-meetup': ['clay','city','pencil','Ряд городских домов и карандаш','A row of city houses and a pencil'],
  'gatherings-choir-first-rehearsal': ['plum','music','chairs','Ноты и стулья для репетиции','Musical notes and rehearsal chairs'],
  'podcasts-zakat-imperii-listening': ['indigo','mic','clock','Микрофон и часы','A microphone and a clock'],
  'podcasts-rozental-gildenstern-listening': ['plum','mic','speech','Микрофон и облачка реплик','A microphone and speech bubbles'],
  'education-spo-college-open-day': ['clay','wrench','doors','Гаечный ключ и вход в учебную мастерскую','A wrench and a workshop entrance'],
  'education-neb-search-student-project': ['ice','documents','book','Листы с заметками и раскрытая книга','Notes and an open book'],
  'cartoons-hedgehog-fog-close-reading': ['ice','fog','film','Полосы тумана и киноплёнка','Bands of fog and a strip of film'],
  'cartoons-tatarsky-clay-animation': ['clay','clay','film','Кусочки цветного пластилина и киноплёнка','Colored modeling clay and a strip of film'],
  'travel-guide-karelia': ['forest','boat','wood','Лодка на Онежском озере и деревянные главы вдали','A boat on Lake Onega and wooden domes in the distance'],
  'travel-guide-kamchatka': ['clay','geyser','volcano','Гейзер на фоне вулканического склона','A geyser beneath a volcanic slope'],
  'travel-guide-baikal': ['ice','rapids','water','Условное изображение истока Ангары у Байкала','A stylized view of the Angara flowing out of Lake Baikal'],
  'travel-guide-altai': ['forest','mount','boat','Горы над озером и небольшая лодка','Mountains overlooking a lake and a small boat'],
  'travel-guide-peterhof': ['amber','cascade','trees','Дворец и ступени фонтанного каскада в парке','A palace and a stepped fountain cascade in a park'],
  'travel-guide-elbrus': ['ice','mount','gondola','Заснеженная гора и кабина канатной дороги','A snowy mountain and a cable car'],
  'travel-guide-sheregesh': ['indigo','skis','trees','Лыжи и хвойный лес на заснеженном склоне','Skis and a conifer forest on a snowy slope'],
  'travel-guide-siberia': ['lagoon','pillars','water','Скальные столбы и широкая река','Rock pillars and a wide river'],
  'travel-guide-sakhalin': ['lagoon','cape','trees','Морской мыс с лесом над берегом','A coastal headland with forest above the shore'],
  'travel-guide-pskov': ['plum','belfry','fortress','Звонница и крепостные стены','A belfry and fortress walls'],
  'article-3478bdec-8b3e-4394-bee1-399b2f89def5': ['clay','bowl','documents','Миска борща и листы документа','A bowl of borscht and pages of a document'],
  'article-49907b54-258c-41bf-baff-7058a7b18547': ['forest','test','pencil','Карточка с галочкой и карандаш','A check-mark card and a pencil']
};

function render(id,[theme,first,second]) {
  const palette = palettes[theme];
  const [ink,mid,light,paper,accent] = palette;
  const shapes = motifs(palette);
  let seed = [...id].reduce((value,letter)=>(Math.imul(value,31)+letter.charCodeAt(0))>>>0,2166136261);
  const random = () => ((seed = (Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const left = random()>.5;
  const orb = left?360:600;
  const horizon = 421+Math.round(random()*47);
  const offset = Math.round(random()*44)-22;
  const landscape = /^travel-(?:top10|guide)-/.test(id);
  const weather = ellipse(orb,229+offset,174,174,light)+ellipse(orb,229+offset,151,151,mid)
    + repeat(6,i=>line(`M${orb-144+i*14} ${129+i*17}q${103+i*15} -47 ${219+i*2} 0`,light,1.3));
  const foreground = landscape ? cut(`M0 ${horizon}Q130 354 287 437T607 421T960 394V600H0Z`,ink)+cut('M0 495Q181 459 346 507T685 492T960 475V600H0Z',mid)
    : cut(`M0 ${horizon}L960 ${horizon-54}V600H0Z`,ink)+line(`M0 ${horizon+25}L960 ${horizon-29}`,light,1.5);
  const confetti = repeat(4000,()=> {
    const x=Math.round(random()*960),y=Math.round(random()*600);
    const color=random()>.6?paper:ink;
    return ellipse(x,y,0.6+random()*1.35,0.35+random()*.8,color);
  });
  const primaryX = second?(left?425:535):480;
  const secondaryX = left?640:320;
  const pictorial = second
    ? ellipse(primaryX,398,190,20,ink)+ellipse(secondaryX,410,111,12,ink)
      + group(shapes[second],`translate(${secondaryX} ${317-offset/2}) scale(${landscape?1.86:1.55})`)
      + group(shapes[first],`translate(${primaryX} ${279+offset}) scale(${landscape?2.45:2.27})`)
    : ellipse(480,404,226,16,ink)+group(shapes[first],'translate(480 288) scale(2.85)');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="600" viewBox="0 0 960 600">
    <defs><linearGradient id="sky" x2="1" y2="1"><stop stop-color="${ink}"/><stop offset="1" stop-color="${mid}"/></linearGradient></defs>
    ${rect(0,0,960,600,'url(#sky)')}
    <g opacity=".45">${weather}</g>
    ${foreground}
    <g opacity=".55">${repeat(16,i=>line(`M${32+i*64} ${530+i%3*13}h${14+i%4*10}`,light,1.2))}</g>
    ${pictorial}
    <g opacity=".15">${confetti}</g>
    <g fill="${accent}" opacity=".82">${ellipse(orb-208,170,4,4,accent)}${ellipse(orb+218,123,3,3,accent)}${ellipse(orb+183,185,5,5,accent)}</g>
  </svg>`;
}

async function main() {
  const destination = path.join(__dirname,'..','assets','editorial','illustrations');
  await fs.mkdir(destination,{recursive:true});
  for (const [id,scene] of Object.entries(scenes)) {
    const source = Buffer.from(render(id,scene));
    await sharp(source).webp({quality:79}).toFile(path.join(destination,`${id}.webp`));
    if (['christmas-calendar','blini-regional'].includes(id)) {
      await sharp(source).resize(480).webp({quality:79}).toFile(path.join(destination,`${id}-480.webp`));
    }
  }
}

if (require.main === module) main().catch(error=>{console.error(error);process.exitCode=1;});
module.exports = { scenes };
