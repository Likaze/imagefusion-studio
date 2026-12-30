import {useState, type ReactNode} from "react";
import {ReactFlow,Background,Controls,Handle,Position,ReactFlowProvider,useReactFlow,useNodesState,type Node,type Viewport,type XYPosition} from "@xyflow/react";
import {Maximize2, RotateCcw, GripHorizontal} from "lucide-react";
type Card = {title:string,body:ReactNode,tone:string,x:number,y:number,width:number};
type Info={card:Card,first:boolean,last:boolean,index:number};
function Step({data:d}:{data:Info}){
 const c=d.card;
 return <div className="stepCard" style={{width:c.width,"--tone":c.tone} as React.CSSProperties}>
  {!d.first && <Handle type="target" position={Position.Left}/>}
  <div className="stepBar"><b>0{d.index+1}</b>{c.title}<GripHorizontal size={17}/></div>
  <div className="nodrag nowheel nopan stepBody">{c.body}</div>
  {!d.last && <Handle type="source" position={Position.Right}/>}
 </div>
}
const types={step:Step};
export type BoardLayout={positions:XYPosition[],viewport:Viewport};
type Props={layout?:BoardLayout,remember:(layout:BoardLayout)=>void,cards:Card[],title:string,action:ReactNode,panel:ReactNode,params:ReactNode};
function Stage({layout,remember,cards,title,action,panel,params}:Props){
 const {fitView,getNodes,getViewport}=useReactFlow();
 const saveLayout=()=>remember({positions:getNodes().map(n=>n.position),viewport:getViewport()});
 const [nodes,update,changes]=useNodesState<Node>(cards.map(({x,y},i)=>({id:String(i),type:"step",position:layout?.positions[i]??{x,y},data:{},dragHandle:".stepBar"})));
 const edges=cards.slice(1).map((c,i)=>({id:"e"+i,source:String(i),target:String(i+1),style:{stroke:c.tone,strokeWidth:2.4}}));
 const fit=()=>requestAnimationFrame(()=>void fitView({padding:.09,duration:240,maxZoom:1}));
 return <div className="nodeStage">
  <div className="boardMenu"><strong>{title}</strong>
   <button onClick={()=>{update(ns=>ns.map((n,i)=>({...n,position:{x:cards[i].x,y:cards[i].y}}))); fit()}}><RotateCcw/>整理</button>
   <button onClick={fit}><Maximize2/>适应</button>
   {params}
  </div>
  <div style={{flex:1,minHeight:0,position:"relative"}}>
  <ReactFlow nodes={nodes.map((n,i)=>({...n,data:{card:cards[i],first:i===0,last:i===cards.length-1,index:i}}))}
   edges={edges} nodeTypes={types} minZoom={.28} maxZoom={1.8} defaultViewport={layout?.viewport} onMoveEnd={saveLayout} onNodeDragStop={saveLayout} fitView={!layout} fitViewOptions={{padding:.08,maxZoom:1}}
   onNodesChange={changes} nodesConnectable={false} deleteKeyCode={null} elementsSelectable={false} onlyRenderVisibleElements={false}>
   <Background color="#3c494a" gap={21} size={1.1}/><Controls showInteractive={false}/>
  </ReactFlow>{panel}</div>
  <div className="boardFooter"><small>拖动标题移动节点　·　滚轮缩放　·　拖空白平移</small>{action}</div>
 </div>
}
export function Board(props:Props){return <ReactFlowProvider><Stage {...props}/></ReactFlowProvider>}
