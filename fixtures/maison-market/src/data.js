export const categories=['전체','가구','조명','패브릭','키친 & 다이닝','오브제'];
export const products=[
{id:'p01',name:'아르코 라운지 체어',english:'Arco Lounge Chair',brand:'오브제 스튜디오',category:'가구',price:248000,original:310000,image:'chair',color:'내추럴 오크',rating:4.9,reviews:128,badge:'BEST',stock:true},
{id:'p02',name:'루나 테이블 램프',english:'Luna Table Lamp',brand:'라이트앤레스트',category:'조명',price:89000,original:110000,image:'lamp',color:'차콜 블랙',rating:4.8,reviews:86,badge:'NEW',stock:true},
{id:'p03',name:'포레스트 모듈 소파',english:'Forest Modular Sofa',brand:'슬로우룸',category:'가구',price:620000,original:780000,image:'sofa',color:'포레스트 그린',rating:4.9,reviews:204,badge:'BEST',stock:true},
{id:'p04',name:'오브 세라믹 볼',english:'Orb Ceramic Bowl',brand:'세라믹 데이즈',category:'오브제',price:38000,original:48000,image:'vase',color:'스카이 블루',rating:4.7,reviews:63,badge:'',stock:true},
{id:'p05',name:'우디 다이닝 체어',english:'Woody Dining Chair',brand:'오브제 스튜디오',category:'가구',price:168000,original:210000,image:'chair',color:'월넛',rating:4.8,reviews:48,badge:'',stock:true},
{id:'p06',name:'이브닝 플로어 램프',english:'Evening Floor Lamp',brand:'라이트앤레스트',category:'조명',price:159000,original:190000,image:'lamp',color:'매트 블랙',rating:4.9,reviews:72,badge:'NEW',stock:true},
{id:'p07',name:'소프트 코튼 쿠션',english:'Soft Cotton Cushion',brand:'슬로우룸',category:'패브릭',price:32000,original:39000,image:'sofa',color:'올리브',rating:4.6,reviews:94,badge:'',stock:false},
{id:'p08',name:'데일리 세라믹 머그',english:'Daily Ceramic Mug',brand:'세라믹 데이즈',category:'키친 & 다이닝',price:24000,original:29000,image:'vase',color:'오트밀',rating:4.8,reviews:112,badge:'NEW',stock:true},
{id:'p09',name:'리브 오크 스툴',english:'Live Oak Stool',brand:'오브제 스튜디오',category:'가구',price:98000,original:120000,image:'chair',color:'내추럴',rating:4.7,reviews:35,badge:'',stock:true},
{id:'p10',name:'글로우 무드 조명',english:'Glow Mood Light',brand:'라이트앤레스트',category:'조명',price:69000,original:89000,image:'lamp',color:'크림',rating:4.9,reviews:52,badge:'BEST',stock:true},
{id:'p11',name:'클라우드 리넨 블랭킷',english:'Cloud Linen Blanket',brand:'슬로우룸',category:'패브릭',price:76000,original:95000,image:'sofa',color:'세이지',rating:4.8,reviews:41,badge:'',stock:true},
{id:'p12',name:'샌드 오브제 볼',english:'Sand Object Bowl',brand:'세라믹 데이즈',category:'오브제',price:42000,original:52000,image:'vase',color:'샌드',rating:4.7,reviews:29,badge:'',stock:false}
];
export const orders=Array.from({length:18},(_,i)=>({id:`MOA-${String(270101+i).padStart(6,'0')}`,product:products[i%products.length].id,date:`2027.01.${String(1+i%9).padStart(2,'0')}`,customer:['김하늘','박서연','이도윤','정유진'][i%4],status:['배송 준비','배송 중','배송 완료'][i%3]}));
export const money=n=>n.toLocaleString('ko-KR');
