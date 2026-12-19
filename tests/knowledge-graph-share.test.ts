import assert from "node:assert/strict";
import test from "node:test";
import { createKnowledgeGraphShareCode, KnowledgeGraphShareError, parseKnowledgeGraphShareCode, type ShareableKnowledgeGraph } from "../app/lib/knowledge-graph-share.ts";

const graph: ShareableKnowledgeGraph = {
  name: "AI Infra 学习地图",
  description: "推理与训练基础设施",
  knowledgeNodes: [
    { id: "root", title: "AI Infra", additionalParentIds: [], depth: 0, position: { x: 0, y: 0 } },
    { id: "inference", title: "推理服务", primaryParentId: "root", additionalParentIds: [], depth: 1, position: { x: 120, y: 156 } },
  ],
  importantNodeIds: ["inference"],
  collapsedNodeIds: [],
  knowledgeDocuments: {
    root: { summary: "基础设施总览", sections: [{ title: "定位", body: "支撑模型训练与推理。" }], keyPoints: ["系统视角"], sourceDocumentIds: ["private-source"] },
  },
};

test("knowledge graph share code round-trips graph structure and cards", async () => {
  const code = await createKnowledgeGraphShareCode(graph);
  assert.match(code, /^ZJ1\.[0-9a-f]{16}\.[A-Za-z0-9_-]+$/u);
  const parsed = await parseKnowledgeGraphShareCode(`\n${code}\n`);
  assert.equal(parsed.graph.name, graph.name);
  assert.deepEqual(parsed.graph.knowledgeNodes, graph.knowledgeNodes);
  assert.deepEqual(parsed.graph.importantNodeIds, ["inference"]);
  assert.equal(parsed.graph.knowledgeDocuments.root.summary, "基础设施总览");
  assert.equal(parsed.graph.knowledgeDocuments.root.sourceDocumentIds, undefined, "private source ids must not be shared");
});

test("knowledge graph share code rejects tampering and malformed input", async () => {
  const code = await createKnowledgeGraphShareCode(graph);
  const [, checksum, payload] = code.split(".");
  const changedChecksum = `${checksum[0] === "0" ? "1" : "0"}${checksum.slice(1)}`;
  await assert.rejects(() => parseKnowledgeGraphShareCode(`ZJ1.${changedChecksum}.${payload}`), KnowledgeGraphShareError);
  await assert.rejects(() => parseKnowledgeGraphShareCode("not-a-share-code"), /有效的知径/u);
});

test("knowledge graph share code drops cards that do not belong to shared nodes", async () => {
  const code = await createKnowledgeGraphShareCode({
    ...graph,
    knowledgeDocuments: { ...graph.knowledgeDocuments, private: { sections: [], keyPoints: ["不可见"] } },
    importantNodeIds: ["inference", "missing"],
  });
  const parsed = await parseKnowledgeGraphShareCode(code);
  assert.deepEqual(Object.keys(parsed.graph.knowledgeDocuments), ["root"]);
  assert.deepEqual(parsed.graph.importantNodeIds, ["inference"]);
});
