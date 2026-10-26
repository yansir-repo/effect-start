import type { SchemaAST } from "effect";

/** An RPC method as `RpcGroup.requests` holds it: the three schemas that cross the wire. */
export type RpcShape = {
  readonly _tag: string;
  readonly payloadSchema: { readonly ast: SchemaAST.AST };
  readonly successSchema: { readonly ast: SchemaAST.AST };
  readonly errorSchema: { readonly ast: SchemaAST.AST };
};

/**
 * Every position in an RPC contract whose schema is `Unknown` or `Any`, as
 * `Method.side.path`. Such a position validates nothing: the contract stops
 * being the API there, so `vp run check:contract` refuses a non-empty result.
 *
 * The walk is over the AST, not source text, so it sees schemas imported from
 * anywhere, Record values (index signatures), tuple/array elements, union
 * members, declaration type parameters, suspended (recursive) schemas, and
 * both sides of every encoding link.
 */
export const opaquePositions = (rpcs: Iterable<RpcShape>): ReadonlyArray<string> =>
  [...rpcs].flatMap((rpc) => [
    ...opaqueIn(rpc.payloadSchema.ast, `${rpc._tag}.payload`),
    ...opaqueIn(rpc.successSchema.ast, `${rpc._tag}.success`),
    ...opaqueIn(rpc.errorSchema.ast, `${rpc._tag}.error`),
  ]);

const opaqueIn = (root: SchemaAST.AST, at: string): ReadonlyArray<string> => {
  const hits: Array<string> = [];
  const seen = new Set<SchemaAST.AST>();
  const visit = (ast: SchemaAST.AST, path: string): void => {
    if (seen.has(ast)) return;
    seen.add(ast);
    for (const link of ast.encoding ?? []) visit(link.to, `${path}<encoded>`);
    switch (ast._tag) {
      case "Unknown":
      case "Any":
        hits.push(`${path}: ${ast._tag}`);
        return;
      case "Declaration":
        ast.typeParameters.forEach((param, index) => visit(param, `${path}<${index}>`));
        return;
      case "Arrays":
        ast.elements.forEach((element, index) => visit(element, `${path}[${index}]`));
        ast.rest.forEach((rest) => visit(rest, `${path}[]`));
        return;
      case "Objects":
        for (const property of ast.propertySignatures) {
          visit(property.type, `${path}.${String(property.name)}`);
        }
        for (const index of ast.indexSignatures) {
          visit(index.parameter, `${path}[key]`);
          visit(index.type, `${path}[*]`);
        }
        return;
      case "Union":
        ast.types.forEach((member, index) => visit(member, `${path}|${index}`));
        return;
      case "Suspend":
        visit(ast.thunk(), path);
        return;
      default:
        return;
    }
  };
  visit(root, at);
  return hits;
};
