import type {Article,SectionKind} from './document'

// Short extracts from the official proceedings. Translations and editorial
// notes are ours. Each row carries its own direct source, including offline.
export const classics:Article[]=[
 {key:'2020.acl-main.703',title:'BART: Denoising Sequence-to-Sequence Pre-training for Natural Language Generation, Translation, and Comprehension',venue:'ACL 2020',authors:'Lewis et al.',page:1,localId:'',move:'方法',
  excerpt:'We present BART, a denoising autoencoder for pretraining sequence-to-sequence models.',
  zh:'我们提出了 BART，一种用于预训练序列到序列模型的去噪自编码器。',
  why:'用一个同位语紧接方法名，先回答“它是什么、用来做什么”。读者能把后面的技术细节放回这个定义。',
  caution:'定义应说清方法的类别和用途。用“全新的框架”代替类别，读者仍不知道你做了什么。'},
 {key:'2023.acl-long.557',title:'Interleaving Retrieval with Chain-of-Thought Reasoning for Knowledge-Intensive Multi-Step Questions',venue:'ACL 2023',authors:'Trivedi et al.',page:1,localId:'',move:'问题',
  excerpt:'Here, what to retrieve depends on what has already been derived, which in turn may depend on what was previously retrieved.',
  zh:'这里，接下来要检索什么取决于已推导出的内容，而这些内容又可能取决于之前检索到的信息。',
  why:'前后两个“取决于”展示了双向依赖。读者从这层关系就能推断为何要让检索与推理交替进行。',
  caution:'在自己的任务里指出具体依赖哪一步的哪项输出。若只有单向依赖，就只写这一层。'},
 {key:'D18-1259',title:'HotpotQA: A Dataset for Diverse, Explainable Multi-hop Question Answering',venue:'EMNLP 2018',authors:'Yang et al.',page:1,localId:'',move:'文献',
  excerpt:'Existing question answering (QA) datasets fail to train QA systems to perform complex reasoning and provide explanations for answers.',
  zh:'现有问答数据集无法训练出既能进行复杂推理、又能解释答案的问答系统。',
  why:'用两种具体能力界定缺口。读者可以据此判断新数据集究竟需要提供什么样的监督。',
  caution:'这段判断对应论文发表时的文献。概括整个领域前需核对近作，写清比较范围。'},
 {key:'N18-1074',title:'FEVER: a Large-scale Dataset for Fact Extraction and VERification',venue:'NAACL 2018',authors:'Thorne et al.',page:1,localId:'',move:'实验',
  excerpt:'To characterize the challenge of the dataset presented, we develop a pipeline approach and compare it to suitably designed oracles.',
  zh:'为了刻画这个数据集的难度，我们构建了一套流水线方法，并将它与专门设计的理想条件对照系统进行比较。',
  why:'先说明实验要回答的问题，再交代方法和对照。这样读者知道为什么需要一个理想条件下的参照。',
  caution:'在正文逐项列出理想对照额外获得的信息，避免把上界当成可部署的结果。'},
 {key:'N19-1423',title:'BERT: Pre-training of Deep Bidirectional Transformers for Language Understanding',venue:'NAACL 2019',authors:'Devlin et al.',page:1,localId:'',move:'方法',
  excerpt:'We introduce a new language representation model called BERT, which stands for Bidirectional Encoder Representations from Transformers.',
  zh:'我们提出了一种新的语言表示模型 BERT，其全称为“来自 Transformer 的双向编码器表示”。',
  why:'第一次出现缩写就说明方法类别和名称含义。读者记住缩写的同时也能抓住核心机制。',
  caution:'只有会反复出现的概念才值得命名。名称中的“新”需要后文给出与既有方法的区别。'},
 {key:'nips2020-rag',title:'Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks',venue:'NeurIPS 2020',authors:'Lewis et al.',page:1,localId:'',move:'边界',
  url:'https://proceedings.neurips.cc/paper/2020/hash/6b493230205f780e1bc26945df7481e5-Abstract.html',
  pdf:'https://proceedings.neurips.cc/paper/2020/file/6b493230205f780e1bc26945df7481e5-Paper.pdf',
  excerpt:'Additionally, providing provenance for their decisions and updating their world knowledge remain open research problems.',
  zh:'此外，如何追溯模型决策的依据、如何更新模型掌握的世界知识，仍是尚待解决的研究问题。',
  why:'将“知识有局限”分解为可追溯性和可更新性，两个问题可以分别定义实验。',
  caution:'如果论文只测了一个方面，应明确另一个问题仍未验证。'},
 {key:'icml2021-clip',title:'Learning Transferable Visual Models From Natural Language Supervision',venue:'ICML 2021',authors:'Radford et al.',page:1,localId:'',move:'问题',
  url:'https://proceedings.mlr.press/v139/radford21a.html',pdf:'https://proceedings.mlr.press/v139/radford21a/radford21a.pdf',
  excerpt:'This restricted form of supervision limits their generality and usability since additional labeled data is needed to specify any other visual concept.',
  zh:'这种受限的监督方式影响了模型的通用性和实用性，因为每引入一种其他视觉概念，都需要额外的标注数据。',
  why:'将抽象的通用性和可观察的标注成本连在一起。“为什么值得解决”有了可检验的答案。',
  caution:'解释原因时要排除其他可能。若只观察到相关性，就保留为一种可能的解释。'}
]

const defaultMove:Record<SectionKind,string>={method:'方法',abstract:'方法',intro:'问题',experiment:'实验',related:'文献',results:'结果',limits:'边界',conclusion:'边界',other:'问题'}
export function rankExamples(list:Article[],section:SectionKind,query:string){
 const words=query.trim().toLowerCase().split(/\s+/).filter(w=>w.length>1)
 const score=(a:Article)=>Number(defaultMove[section]===a.move)*2+words.reduce((s,w)=>s+(Object.values(a).join(' ').toLowerCase().includes(w)?5:0),0)
 return list.map(a=>({a,k:score(a)})).sort((a,b)=>b.k-a.k).map(x=>x.a)
}
export const moves:Record<string,string>={
 方法:'这句话交代了作者采取的具体操作。可以借用它组织“对象、动作、目的”的顺序。',
 问题:'留意句子如何限定困难出现的场景。写引言时可以沿着这个条件说明为何需要新的比较。',
 实验:'留意评估对象和比较条件。说明对照能排除哪种解释，有助于读者理解实验目的。',
 结果:'先找出比较对象、指标与范围。只有自己的实验也支持时，才能使用相应的结论强度。',
 文献:'先概括相邻路线解决了什么，再明确你比较的维度，有助于解释研究差异。',
 边界:'把局限写成可观察的条件，便于区分已经验证和仍需验证的情形。',
 背景:'检查这句话引入了哪些必要概念。只留下理解下一步论证所需的背景。'
}
