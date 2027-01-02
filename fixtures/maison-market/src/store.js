const initial={cart:[],favorites:[],profile:{name:'김하늘',email:'hello@example.test'}};
let stored;try{stored=JSON.parse(localStorage.getItem('moa-fixture-v1')||'null')}catch{}
export const state={...initial,...stored,category:'전체',sort:'recommended',query:'',page:1,onlyStock:false,onlyNew:false,brand:''};
export function persist(){localStorage.setItem('moa-fixture-v1',JSON.stringify({cart:state.cart,favorites:state.favorites,profile:state.profile}));}
export function addToCart(id,qty=1){const item=state.cart.find(x=>x.id===id);if(item)item.qty+=qty;else state.cart.push({id,qty});persist()}
export function favorite(id){state.favorites=state.favorites.includes(id)?state.favorites.filter(x=>x!==id):[...state.favorites,id];persist()}
export function reset(){localStorage.removeItem('moa-fixture-v1');location.reload()}
