export type KnowledgeNode = {
  id: string;
  title: string;
  primaryParentId?: string;
  additionalParentIds: string[];
  depth: number;
  position: { x: number; y: number };
  detached?: boolean;
};

const BASE_NODE_WIDTH = 168;
const MAX_NODE_WIDTH = 840;

const estimatedTitleWidth = (title: string, depth: number) => Array.from(title.trim()).reduce((width, character) => {
  if (/\s/.test(character)) return width + 5;
  if (/[\u2e80-\u9fff\uf900-\ufaff]/.test(character)) return width + (depth === 0 ? 18 : 16);
  if (/[A-Z0-9]/.test(character)) return width + (depth === 0 ? 11 : 10);
  return width + (depth === 0 ? 9 : 8);
}, depth === 0 ? 44 : 38);

export const knowledgeNodeWidth = (title: string, depth = 2) => {
  return Math.min(MAX_NODE_WIDTH, Math.max(BASE_NODE_WIDTH, Math.ceil(estimatedTitleWidth(title, depth))));
};

export const arrangeMindMapPositions = (nodes: KnowledgeNode[]) => {
  if (!nodes.length) return nodes;
  const root = nodes.find((node) => !node.primaryParentId && !node.detached) ?? nodes[0];
  const childrenOf = (id: string) => nodes.filter((node) => !node.detached && node.primaryParentId === id);
  const positions = new Map<string, { x: number; y: number }>();
  const columnGap = 34;
  const rowGap = 156;
  const subtreeWidths = new Map<string, number>();
  const subtreeWidth = (node: KnowledgeNode): number => {
    const cached = subtreeWidths.get(node.id);
    if (cached !== undefined) return cached;
    const children = childrenOf(node.id);
    const childrenWidth = children.length
      ? children.reduce((total, child) => total + subtreeWidth(child), 0) + columnGap * (children.length - 1)
      : 0;
    const width = Math.max(knowledgeNodeWidth(node.title, node.depth), childrenWidth);
    subtreeWidths.set(node.id, width);
    return width;
  };
  const placeBranch = (node: KnowledgeNode, depth: number, left: number): number => {
    const children = childrenOf(node.id);
    const branchWidth = subtreeWidth(node);
    let center = left + branchWidth / 2;
    if (!children.length) {
      center = left + branchWidth / 2;
    } else {
      const childrenWidth = children.reduce((total, child) => total + subtreeWidth(child), 0) + columnGap * (children.length - 1);
      let childLeft = left + (branchWidth - childrenWidth) / 2;
      const childCenters = children.map((child) => {
        const childCenter = placeBranch(child, depth + 1, childLeft);
        childLeft += subtreeWidth(child) + columnGap;
        return childCenter;
      });
      center = (childCenters[0] + childCenters[childCenters.length - 1]) / 2;
    }
    // Stored x remains compatible with legacy 168px nodes: x + 84 is the
    // stable center anchor. Rendering compensates for the actual node width.
    positions.set(node.id, { x: center - BASE_NODE_WIDTH / 2, y: depth * rowGap });
    return center;
  };
  const totalWidth = subtreeWidth(root);
  placeBranch(root, 0, 0);
  const rootAnchorX = positions.get(root.id)?.x ?? 0;
  positions.forEach((position, id) => positions.set(id, { x: position.x - rootAnchorX, y: position.y }));

  let orphanRow = 1;
  return nodes.map((node) => ({
    ...node,
    position: positions.get(node.id) ?? { x: totalWidth / 2 + columnGap, y: orphanRow++ * rowGap },
  }));
};

export const getDescendants = (nodes: KnowledgeNode[], id: string) => {
  const result: string[] = [];
  const visit = (parent: string) => nodes.filter((node) => node.primaryParentId === parent).forEach((node) => { result.push(node.id); visit(node.id); });
  visit(id);
  return result;
};

export const getAncestors = (nodes: KnowledgeNode[], id: string) => {
  const result: string[] = [];
  let current = nodes.find((node) => node.id === id);
  const visited = new Set<string>();
  while (current?.primaryParentId && !visited.has(current.primaryParentId)) {
    visited.add(current.primaryParentId);
    result.unshift(current.primaryParentId);
    current = nodes.find((node) => node.id === current?.primaryParentId);
  }
  return result;
};

export const getAllDescendants = (nodes: KnowledgeNode[], id: string) => {
  const result = new Set<string>();
  const visit = (parent: string) => nodes.filter((node) => node.primaryParentId === parent || node.additionalParentIds.includes(parent)).forEach((node) => { if (!result.has(node.id)) { result.add(node.id); visit(node.id); } });
  visit(id);
  return Array.from(result);
};

export const refreshDepths = (nodes: KnowledgeNode[]) => {
  const findDepth = (node: KnowledgeNode, seen = new Set<string>()): number => {
    if (!node.primaryParentId || seen.has(node.id)) return 0;
    const parent = nodes.find((item) => item.id === node.primaryParentId);
    if (!parent) return 0;
    return 1 + findDepth(parent, new Set([...seen, node.id]));
  };
  return nodes.map((node) => ({ ...node, depth: findDepth(node) }));
};

export const orderKnowledgeNodes = (nodes: KnowledgeNode[], collapsedIds: string[] = []) => {
  const ordered: KnowledgeNode[] = [];
  const visited = new Set<string>();
  const visit = (node: KnowledgeNode) => {
    if (visited.has(node.id)) return;
    visited.add(node.id);
    ordered.push(node);
    if (!collapsedIds.includes(node.id)) nodes.filter((child) => child.primaryParentId === node.id).forEach(visit);
  };
  nodes.filter((node) => !node.primaryParentId).forEach(visit);
  nodes.filter((node) => !visited.has(node.id) && (!node.primaryParentId || !nodes.some((parent) => parent.id === node.primaryParentId))).forEach(visit);
  return ordered;
};
