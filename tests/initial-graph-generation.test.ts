import test from "node:test";
import assert from "node:assert/strict";
import { initialGraphQualityIssues, initialGraphSystemPrompt, normalizeInitialGraph } from "../app/lib/initial-graph-generation.ts";

test("normalizes an entity-relation response into a connected graph", () => {
  const graph = normalizeInitialGraph({
    title: "AI Infra 知识图谱",
    description: "从模型计算到在线服务的核心系统关系。",
    rootId: "ai-infra",
    nodes: [
      { id: "ai-infra", title: "AI Infra", description: "支撑模型训练与推理的基础设施体系。", keyPoints: ["计算资源", "系统软件"] },
      { id: "inference", title: "推理服务", description: "将模型能力转化为在线请求响应的系统。", keyPoints: ["低延迟", "高吞吐"] },
      { id: "batching", title: "连续批处理", description: "在请求执行期间动态组合与移除序列。", keyPoints: ["动态组批", "吞吐提升"] },
      { id: "kv-cache", title: "KV Cache", description: "复用注意力键值状态以减少重复计算。", keyPoints: ["显存占用", "计算复用"] },
      { id: "scheduler", title: "GPU 调度", description: "分配加速器资源并协调任务执行次序。", keyPoints: ["资源分配", "优先级"] },
    ],
    relations: [
      { sourceId: "ai-infra", targetId: "inference", kind: "hierarchy", label: "包含" },
      { sourceId: "inference", targetId: "batching", kind: "hierarchy", label: "包含" },
      { sourceId: "inference", targetId: "kv-cache", kind: "hierarchy", label: "包含" },
      { sourceId: "ai-infra", targetId: "scheduler", kind: "hierarchy", label: "包含" },
      { sourceId: "scheduler", targetId: "batching", kind: "related", label: "影响" },
    ],
  }, "AI Infra");

  assert.equal(graph.nodes.find((node) => node.id === "ai-infra")?.parentId, null);
  assert.equal(graph.nodes.find((node) => node.id === "batching")?.parentId, "inference");
  assert.deepEqual(graph.nodes.find((node) => node.id === "batching")?.relatedIds, ["scheduler"]);
  assert.equal(graph.relations.filter((relation) => relation.kind === "hierarchy").length, graph.nodes.length - 1);
  assert.equal(graph.relations.filter((relation) => relation.kind === "related").length, 1);
  assert.equal(graph.title, "AI Infra 学习地图");
});

test("removes course-outline nodes, duplicates, dangling edges and verbose fields", () => {
  const graph = normalizeInitialGraph({
    rootId: "root",
    nodes: [
      { id: "root", title: "数据库", description: "数据库是用于组织、存储、检索和维护结构化信息并支持多类应用长期运行的非常复杂的软件系统。", keyPoints: ["理解事务", "掌握索引"] },
      { id: "basic", title: "基础知识", description: "章节", keyPoints: [] },
      { id: "learn", title: "理解事务的核心概念", description: "章节", keyPoints: [] },
      { id: "transaction", title: "事务", description: "保证一组数据操作具备一致提交边界。", keyPoints: ["理解原子性", "隔离级别"] },
      { id: "index", title: "索引", description: "用额外数据结构降低记录定位成本。", keyPoints: ["B+ 树", "写放大"] },
      { id: "duplicate-index", title: "索 引", description: "重复节点", keyPoints: ["重复"] },
      { id: "query", title: "查询优化器", description: "评估候选执行计划并选择较低成本方案。", keyPoints: ["代价模型", "统计信息"] },
      { id: "storage", title: "存储引擎", description: "管理数据页、日志与持久化读写。", keyPoints: ["数据页", "预写日志"] },
    ],
    relations: [
      { sourceId: "root", targetId: "transaction", kind: "hierarchy", label: "包含" },
      { sourceId: "root", targetId: "index", kind: "hierarchy", label: "包含" },
      { sourceId: "root", targetId: "query", kind: "hierarchy", label: "包含" },
      { sourceId: "root", targetId: "storage", kind: "hierarchy", label: "包含" },
      { sourceId: "ghost", targetId: "index", kind: "related", label: "影响" },
      { sourceId: "index", targetId: "index", kind: "related", label: "关联" },
    ],
  }, "数据库");

  assert.deepEqual(graph.nodes.map((node) => node.title), ["数据库", "事务", "索引", "查询优化器", "存储引擎"]);
  assert.ok(graph.nodes.every((node) => Array.from(node.description).length <= 48));
  assert.deepEqual(graph.nodes[0].keyPoints, ["事务", "索引"]);
  assert.ok(graph.relations.every((relation) => graph.nodes.some((node) => node.id === relation.sourceId) && graph.nodes.some((node) => node.id === relation.targetId)));
  assert.ok(graph.relations.every((relation) => relation.sourceId !== relation.targetId));
});

test("keeps backward compatibility with legacy parentId output", () => {
  const graph = normalizeInitialGraph({
    nodes: [
      { id: "root", title: "操作系统", parentId: null },
      { id: "process", title: "进程", parentId: "root" },
      { id: "memory", title: "虚拟内存", parentId: "root" },
      { id: "fs", title: "文件系统", parentId: "root" },
    ],
  }, "操作系统");
  assert.deepEqual(graph.nodes.slice(1).map((node) => node.parentId), ["root", "root", "root"]);
});

test("accepts non-Latin model ids and Chinese relation kinds", () => {
  const graph = normalizeInitialGraph({
    rootId: "操作系统",
    nodes: [
      { id: "操作系统", title: "操作系统" },
      { id: "进程", title: "进程" },
      { id: "虚拟内存", title: "虚拟内存" },
      { id: "文件系统", title: "文件系统" },
    ],
    relations: [
      { sourceId: "操作系统", targetId: "进程", kind: "层级", label: "包含" },
      { sourceId: "操作系统", targetId: "虚拟内存", kind: "层级", label: "包含" },
      { sourceId: "操作系统", targetId: "文件系统", kind: "层级", label: "包含" },
      { sourceId: "虚拟内存", targetId: "进程", kind: "关联", label: "服务" },
    ],
  }, "操作系统");
  assert.equal(graph.nodes[0].id, "node-1");
  assert.equal(graph.nodes.find((node) => node.title === "进程")?.parentId, "node-1");
  assert.equal(graph.relations.filter((relation) => relation.kind === "related").length, 1);
});

test("prompt defines compact entity nodes and explicit relations", () => {
  assert.match(initialGraphSystemPrompt, /不是编写课程目录/);
  assert.match(initialGraphSystemPrompt, /relations/);
  assert.match(initialGraphSystemPrompt, /2—4 条有意义的跨分支关系/);
  assert.match(initialGraphSystemPrompt, /12—32 个中文字/);
  assert.match(initialGraphSystemPrompt, /用户学习主题 \+ 学习地图/);
  assert.match(initialGraphSystemPrompt, /关键代际或范式作为主干/);
  assert.match(initialGraphSystemPrompt, /所有节点都直接挂在根节点下的扁平清单/);
});

test("uses the user topic for a stable learning-map title instead of model prose", () => {
  const graph = normalizeInitialGraph({
    title: "一份覆盖训练推理资源调度与工程实践的超长人工智能基础设施知识图谱",
    nodes: [
      { id: "root", title: "AI Infra" },
      { id: "training", title: "训练系统", parentId: "root" },
      { id: "inference", title: "推理系统", parentId: "root" },
      { id: "scheduling", title: "资源调度", parentId: "root" },
    ],
  }, "AI Infra");

  assert.equal(graph.title, "AI Infra 学习地图");
});

test("accepts a concrete technology evolution graph with branches and cross-links", () => {
  const graph = normalizeInitialGraph({
    rootId: "cv",
    nodes: [
      { id: "cv", title: "计算机视觉" },
      { id: "features", title: "手工特征时代" },
      { id: "cnn", title: "CNN 时代" },
      { id: "efficient", title: "高效小模型" },
      { id: "vit", title: "ViT 时代" },
      { id: "vlp", title: "视觉语言预训练" },
      { id: "mlm", title: "多模态大模型" },
      { id: "edge", title: "端侧部署" },
      { id: "frontier", title: "原生多模态" },
      { id: "engineering", title: "工程落地" },
    ],
    relations: [
      { sourceId: "cv", targetId: "features", kind: "hierarchy", label: "起点" },
      { sourceId: "features", targetId: "cnn", kind: "hierarchy", label: "演进" },
      { sourceId: "cnn", targetId: "efficient", kind: "hierarchy", label: "演进" },
      { sourceId: "cnn", targetId: "vit", kind: "hierarchy", label: "演进" },
      { sourceId: "vit", targetId: "vlp", kind: "hierarchy", label: "演进" },
      { sourceId: "vlp", targetId: "mlm", kind: "hierarchy", label: "演进" },
      { sourceId: "efficient", targetId: "edge", kind: "hierarchy", label: "支持" },
      { sourceId: "mlm", targetId: "frontier", kind: "hierarchy", label: "演进" },
      { sourceId: "frontier", targetId: "engineering", kind: "hierarchy", label: "落地" },
      { sourceId: "vit", targetId: "edge", kind: "related", label: "支持" },
      { sourceId: "mlm", targetId: "engineering", kind: "related", label: "应用" },
    ],
  }, "计算机视觉技术演进");

  assert.deepEqual(initialGraphQualityIssues(graph), []);
  assert.ok(graph.nodes.every((node) => Array.from(node.title).length <= 24));
  assert.equal(graph.relations.filter((relation) => relation.kind === "related").length, 2);
});

test("flags a sparse flat initial graph for one bounded quality-repair pass", () => {
  const graph = normalizeInitialGraph({
    rootId: "root",
    nodes: [
      { id: "root", title: "计算机视觉" },
      { id: "a", title: "SIFT" },
      { id: "b", title: "CNN" },
      { id: "c", title: "ViT" },
    ],
    relations: [
      { sourceId: "root", targetId: "a", kind: "hierarchy", label: "包含" },
      { sourceId: "root", targetId: "b", kind: "hierarchy", label: "包含" },
      { sourceId: "root", targetId: "c", kind: "hierarchy", label: "包含" },
    ],
  }, "计算机视觉");
  const issues = initialGraphQualityIssues(graph);
  assert.ok(issues.some((issue) => issue.includes("节点不足")));
  assert.ok(issues.some((issue) => issue.includes("过于扁平")));
});
