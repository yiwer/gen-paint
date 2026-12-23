import { mkdirSync,writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { preparePublication } from 'gen-paint/publish'
import { encodeSVG } from 'gen-paint/paint'
import { loadCollection } from './collections.mjs'

const cel = cel=>({cel})
const money = {decimal:2,unit:'CNY'}
const price = {record:{list:money,offer:{optional:money}}}
const card = {record:{title:'string',subtitle:'string',pricing:price}}
const text = (id,expr,size,fill='#132828')=>({
  kind:'inline',id,direction:'ltr',align:'start',baseline:cel('box.height / 2 + '+Math.round(size*.36)),
  minScale:450,maxScale:1000,
  spans:[{text:cel(expr),size,fill,language:'zh',fonts:['han','latin']}]
})
const details = {
  params:{card},body:{kind:'scope',id:'details',value:cel('props.card'),as:'info',body:{
    kind:'tracks',id:'lines',axis:'y',padding:[0,3000,2000,3000],children:[
      {fr:1,min:6500,body:text('name','info.title',5200)},
      {size:5700,body:text('hanName','info.subtitle',3550,'#476967')},
      {size:6300,when:cel('present(info.pricing.offer)'),body:text('special',"'SPECIAL'",3000,'#CE4020')},
      {size:7800,body:{kind:'scope',id:'price',value:cel('info.pricing.offer'),as:'deal',
        body:text('sale',"'CNY  ' + string(deal)",4500,'#CE4020'),
        empty:text('regular',"'CNY  ' + string(info.pricing.list)",4500)}}
    ]
  }}
}
export function cards() {
  const {design:source,bytes,data}=loadCollection('catalog')
  const {schema,resources,views,expression}=source
  const artwork={kind:'use',id:'artwork',component:'ObjectPlate',
    args:Object.fromEntries(['tone','mat','form','shades'].map(k=>[k,cel('item.product.'+k)]))}
  const design={version:'design/0.7',expression,schema,resources,views,
    components:{ObjectPlate:source.components.ObjectPlate,Details:details},
    outputs:[{id:'cards',width:233000,height:220000,
      layout:{kind:'grid',columns:2,rows:5,padding:[8000,8000,8000,8000],gap:[7000,6000]},
      repeat:{list:cel('views.assortment.rows'),as:'item',key:cel('item.sku')},
      body:{kind:'tracks',axis:'x',id:'panel',gap:5500,children:[
        {size:41000,body:artwork},
        {fr:1,min:35000,body:{kind:'use',id:'copy',component:'Details',args:{card:{fields:{
          title:cel('item.product.name'),subtitle:cel('item.product.zh'),
          pricing:{fields:{list:cel('item.product.price'),offer:cel('item.product.offer')}}
        }}}}}
      ]}}]}
  return {design,bytes,data}
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const {design,bytes,data}=cards(), dir=process.argv[2]??'out/cards'
  const result=preparePublication(design,bytes).compose(data)
  mkdirSync(dir,{recursive:true})
  for (const [key,value] of Object.entries({design,...result}))
    writeFileSync(join(dir,key+'.json'),JSON.stringify(value,null,2))
  encodeSVG(result.paint).forEach((svg,i)=>writeFileSync(join(dir,(i+1)+'.svg'),svg))
}
