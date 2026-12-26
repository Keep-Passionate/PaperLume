const name=/^[a-f0-9]{64}\.png$/
const graphic=/^\\includegraphics\[width=(0\.[1-9][0-9]?|1(?:\.0{1,2})?)\\linewidth\]\{figures\/([0-9a-f]{64}\.png)\}$/
export const validFigureLabel=(label:string)=>/^[a-zA-Z][a-zA-Z0-9:._+-]{0,88}$/.test(label)
export function figureAt(line:string){
  const m=line.trim().match(graphic)
  if(!m)return
  return {percent:Math.round(+m[1]*100),url:'https://figures.paperlume.invalid/'+m[2]}
}
export function figureText(asset:string,width:number,caption:string,label:string){
  if(!name.test(asset)||!Number.isInteger(width)||width<10||width>100||!validFigureLabel(label)||/[\n\r]/.test(caption))
    throw Error('请核对图片名称、宽度和图注。')
  return ['','\\begin{figure}[htbp]','\\centering',
   '\\includegraphics[width='+(width/100).toFixed(2)+'\\linewidth]{figures/'+asset+'}',
   '\\caption{'+(caption||'填写图注')+'}','\\label{'+label+'}','\\end{figure}',''].join('\n')
}

// Approximate numbering in the current preview. XeLaTeX resolves cross-section
// references when typesetting the full manuscript.
export function displayLabels(lines:string[]){
  const labels=new Map<string,number>(),captions=new Map<number,string>()
  let n=0,equation=0,figure=0,table=0,section=0,env=''
  lines.forEach((row,i)=>{
    const s=row.trim()
    if(!s||s.startsWith('%'))return
    for(const t of s.matchAll(/\\(?:begin\{(figure|table|equation|align|gather|multline)\*?\}|end\{(figure|table)\*?\}|section\{|caption\{|label\{([^{}]+)\})/g)){
      const [m,start,end,label]=t
      if(start==='figure'||start==='table'){env=start;n=0}
      else if(start){n=m.includes('*')?0:++equation}
      else if(end){env='';n=0}
      else if(label){if(n)labels.set(label,n)}
      else if(m==='\\section{')n=++section
      else if(m==='\\caption{'&&env){
        n=env==='figure'?++figure:++table
        captions.set(i+1,(env==='figure'?'图 ':'表 ')+n+'　')
      }
    }
  })
  return {labels,captions}
}
