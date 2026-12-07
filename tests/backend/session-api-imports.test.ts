import { globSync, readFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { parseSync, Visitor, type ESTree } from "rolldown/utils";
import { expect, it } from "vitest";

function literalPath(node: ESTree.Expression | ESTree.Argument | undefined) {
  if (node?.type === "Literal" && typeof node.value === "string")
    return node.value;
  if (node?.type === "TemplateLiteral" && !node.expressions.length)
    return node.quasis[0].value.cooked;
}

function sessionApiImports(root: string) {
  const forbidden = resolve(root, "src/lib/client/session-api");
  const violations: string[] = [];
  for (const file of globSync(
    [
      "src/server/**/*.{ts,tsx,js,jsx,mts,cts,mjs,cjs}",
      "src/lib/client/*-validation.ts",
    ],
    { cwd: root, exclude: ["**/*.d.{ts,cts,mts}"] },
  )) {
    function check(specifier: string | null | undefined) {
      if (
        !specifier?.startsWith("@/") &&
        !specifier?.startsWith("./") &&
        !specifier?.startsWith("../")
      )
        return;
      const path = specifier.startsWith("@/")
        ? resolve(root, "src", specifier.slice(2))
        : resolve(root, dirname(file), specifier);
      if ([forbidden, forbidden + ".ts", forbidden + ".js"].includes(path))
        violations.push(`${file.split(sep).join("/")} imports ${specifier}`);
    }

    const { program, errors } = parseSync(
      file,
      readFileSync(resolve(root, file), "utf8"),
    );
    expect(errors, file).toEqual([]);
    new Visitor({
      ImportDeclaration(node) {
        if (node.importKind === "type") return;
        if (
          !node.specifiers.length ||
          node.specifiers.some(
            (s) => s.type !== "ImportSpecifier" || s.importKind !== "type",
          )
        )
          check(node.source.value);
      },
      TSImportEqualsDeclaration(node) {
        if (
          node.importKind !== "type" &&
          node.moduleReference.type === "TSExternalModuleReference"
        )
          check(node.moduleReference.expression.value);
      },
      ExportNamedDeclaration(node) {
        if (
          node.exportKind !== "type" &&
          (!node.specifiers.length ||
            node.specifiers.some((s) => s.exportKind !== "type"))
        )
          check(node.source?.value);
      },
      ExportAllDeclaration(node) {
        if (node.exportKind !== "type") check(node.source.value);
      },
      ImportExpression(node) {
        check(literalPath(node.source));
      },
      CallExpression(node) {
        if (node.callee.type === "Identifier" && node.callee.name === "require")
          check(literalPath(node.arguments[0]));
      },
    }).visit(program);
  }
  return violations.sort();
}

it("keeps session HTTP requests out of server code and client validators", () => {
  expect(sessionApiImports(process.cwd())).toEqual([]);
});

it("reports only runtime session HTTP imports in the fixture project", () => {
  expect(
    sessionApiImports(resolve("tests/fixtures/session-api-imports")),
  ).toEqual([
    "src/lib/client/example-validation.ts imports ./session-api",
    "src/server/runtime.cts imports @/lib/client/session-api",
  ]);
});
