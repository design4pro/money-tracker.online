import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { useEffect, type ReactNode } from 'react';
import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { NotFound, RouteError } from '~/components/route-status';
import { useMarkHydrated } from '~/hooks/use-mark-hydrated';

const webDir = process.cwd();
const src = resolve(webDir, 'src');
const routesDir = resolve(src, 'routes');

/** Every module under `src/routes`, nested folders included, minus the ones the route generator ignores (`-x`). */
function routeFiles(dir = routesDir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('-')) return [];
    const path = resolve(dir, entry.name);
    if (entry.isDirectory()) return routeFiles(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

const parsed = new Map<string, ts.SourceFile>();
function parse(file: string): ts.SourceFile {
  let sf = parsed.get(file);
  if (!sf) {
    sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    parsed.set(file, sf);
  }
  return sf;
}

/** Visits `node`'s descendants, skipping nested functions: hooks and returns there belong to another component. */
function visitOwn(node: ts.Node, visit: (node: ts.Node) => void): void {
  ts.forEachChild(node, (child) => {
    if (ts.isFunctionLike(child)) return;
    visit(child);
    visitOwn(child, visit);
  });
}

function findCall(sf: ts.Node, test: (call: ts.CallExpression) => boolean): ts.CallExpression | undefined {
  let found: ts.CallExpression | undefined;
  const visit = (node: ts.Node) => {
    if (!found && ts.isCallExpression(node) && test(node)) found = node;
    if (!found) ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

const isIdentifierCall = (call: ts.CallExpression, name: string) =>
  ts.isIdentifier(call.expression) && call.expression.text === name;

const isMethodCall = (call: ts.CallExpression, name: string) =>
  ts.isPropertyAccessExpression(call.expression) && call.expression.name.text === name;

/** `expr` without the parentheses, `as` and `satisfies` around it. */
function bare(expr: ts.Expression): ts.Expression {
  while (ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr) || ts.isSatisfiesExpression(expr)) {
    expr = expr.expression;
  }
  return expr;
}

const NO_OPTIONS = ts.factory.createObjectLiteralExpression();

/** The options object of the module's `createRootRoute({...})` or `createFileRoute('/id')({...})`, with the id. */
function routeOptions(sf: ts.SourceFile): { id: string; options: ts.ObjectLiteralExpression } | undefined {
  const call = findCall(
    sf,
    (call) =>
      isIdentifierCall(call, 'createRootRoute') ||
      (ts.isCallExpression(call.expression) && isIdentifierCall(call.expression, 'createFileRoute')),
  );
  if (!call) return undefined;
  const arg = call.arguments[0] && bare(call.arguments[0]);
  if (arg && !ts.isObjectLiteralExpression(arg)) throw new Error(`${sf.fileName}: route options are not an object`);
  const options = arg ?? NO_OPTIONS;
  if (isIdentifierCall(call, 'createRootRoute')) return { id: '__root__', options };
  const idArg = (call.expression as ts.CallExpression).arguments[0];
  if (!idArg || !ts.isStringLiteral(idArg)) throw new Error(`${sf.fileName}: createFileRoute without a string id`);
  return { id: idArg.text, options };
}

function property(options: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
  for (const prop of options.properties) {
    if (ts.isPropertyAssignment(prop) && ts.isIdentifier(prop.name) && prop.name.text === name) return prop.initializer;
    if (ts.isShorthandPropertyAssignment(prop) && prop.name.text === name) return prop.name;
    if (ts.isMethodDeclaration(prop) && ts.isIdentifier(prop.name) && prop.name.text === name) {
      return ts.factory.createFunctionExpression(undefined, undefined, undefined, undefined, [], undefined, prop.body!);
    }
  }
  return undefined;
}

const isUnset = (options: ts.ObjectLiteralExpression, name: string) => property(options, name) === undefined;

const isLiteral = (expr: ts.Expression | undefined, kind: ts.SyntaxKind) =>
  expr !== undefined && bare(expr).kind === kind;

/** The object literal at `options[name]`, which must be written out so the test can read it. */
function objectProperty(options: ts.ObjectLiteralExpression, name: string, label: string) {
  const expr = property(options, name);
  if (expr === undefined) return undefined;
  const object = bare(expr);
  if (!ts.isObjectLiteralExpression(object)) throw new Error(`${label}.${name} must be an object literal`);
  return object;
}

type Component = { sf: ts.SourceFile; fn: ts.FunctionLikeDeclaration; name: string };

function resolveModule(from: ts.SourceFile, specifier: string): string | undefined {
  let base: string;
  if (specifier.startsWith('~/')) base = resolve(src, specifier.slice(2));
  else if (specifier.startsWith('.')) base = resolve(dirname(from.fileName), specifier);
  else return undefined;
  return ['', '.tsx', '.ts', '/index.tsx', '/index.ts']
    .map((ext) => base + ext)
    .find((path) => /\.tsx?$/.test(path) && existsSync(path));
}

/** Finds the function a component name refers to in `sf`, following named imports from the app's own modules. */
function resolveName(sf: ts.SourceFile, name: string): Component | undefined {
  for (const statement of sf.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === name) return { sf, fn: statement, name };
    if (ts.isVariableStatement(statement)) {
      for (const decl of statement.declarationList.declarations) {
        const init = decl.initializer;
        if (ts.isIdentifier(decl.name) && decl.name.text === name && init) {
          if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) return { sf, fn: init, name };
        }
      }
    }
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const bindings = statement.importClause?.namedBindings;
      if (!bindings || !ts.isNamedImports(bindings)) continue;
      const element = bindings.elements.find((el) => el.name.text === name);
      if (!element) continue;
      const file = resolveModule(sf, statement.moduleSpecifier.text);
      return file ? resolveName(parse(file), (element.propertyName ?? element.name).text) : undefined;
    }
  }
  return undefined;
}

function resolveComponent(sf: ts.SourceFile, expr: ts.Expression, label: string): Component {
  if (ts.isArrowFunction(expr) || ts.isFunctionExpression(expr)) return { sf, fn: expr, name: label };
  const component = ts.isIdentifier(expr) ? resolveName(sf, expr.text) : undefined;
  if (!component) throw new Error(`${label}: cannot find the function passed here`);
  return component;
}

function callsHook(fn: ts.FunctionLikeDeclaration): boolean {
  let calls = false;
  if (fn.body) {
    visitOwn(fn.body, (node) => {
      if (ts.isCallExpression(node) && isIdentifierCall(node, 'useMarkHydrated')) calls = true;
    });
  }
  return calls;
}

/** The component tag at the root of each JSX tree the function returns. */
function rootTags(fn: ts.FunctionLikeDeclaration): (string | undefined)[] {
  const unwrap = (expr: ts.Expression): string | undefined => {
    while (ts.isParenthesizedExpression(expr)) expr = expr.expression;
    if (ts.isJsxElement(expr)) return expr.openingElement.tagName.getText();
    if (ts.isJsxSelfClosingElement(expr)) return expr.tagName.getText();
    return undefined;
  };
  if (!fn.body) return [];
  if (!ts.isBlock(fn.body)) return [unwrap(fn.body)];
  const tags: (string | undefined)[] = [];
  visitOwn(fn.body, (node) => {
    if (ts.isReturnStatement(node) && node.expression) tags.push(unwrap(node.expression));
  });
  return tags;
}

/**
 * True when the component sets the flag after everything it renders: it calls the hook itself, or every tree it
 * returns is wrapped in a component that calls it (the `_app` route through `Shell`).
 */
function marksHydrated({ sf, fn }: Component): boolean {
  if (callsHook(fn)) return true;
  const tags = rootTags(fn);
  return (
    tags.length > 0 &&
    tags.every((tag) => {
      const wrapper = tag && /^[A-Z]/.test(tag) ? resolveName(sf, tag) : undefined;
      return wrapper !== undefined && callsHook(wrapper.fn);
    })
  );
}

/* The `tanstackStart()` options in vite.config.ts: where the routes live and how route modules are code-split. */

const viteSf = parse(resolve(webDir, 'vite.config.ts'));
const startPluginCall = findCall(viteSf, (call) => isIdentifierCall(call, 'tanstackStart'));
const startPluginArg = startPluginCall?.arguments[0] && bare(startPluginCall.arguments[0]);
if (startPluginArg && !ts.isObjectLiteralExpression(startPluginArg)) {
  throw new Error('vite.config.ts: pass tanstackStart() an object literal, so this test can read it');
}
const startPluginOptions = startPluginArg ?? NO_OPTIONS;
const routerPluginOptions = objectProperty(startPluginOptions, 'router', 'tanstackStart()') ?? NO_OPTIONS;
const codeSplitting =
  objectProperty(routerPluginOptions, 'codeSplittingOptions', 'tanstackStart().router') ?? NO_OPTIONS;

/** `[['component'], ...]` written out as literals, the only form the code splitter reads per route. */
function groupings(expr: ts.Expression, label: string): string[][] {
  const fail = () => new Error(`${label} must be an array literal of arrays of string literals`);
  const outer = bare(expr);
  if (!ts.isArrayLiteralExpression(outer)) throw fail();
  return outer.elements.map((group) => {
    const inner = bare(group);
    if (!ts.isArrayLiteralExpression(inner)) throw fail();
    return inner.elements.map((key) => {
      if (!ts.isStringLiteral(key)) throw fail();
      return key.text;
    });
  });
}

/**
 * The code splitter's own default (`defaultCodeSplitGroupings` in `@tanstack/router-plugin`), used unless the plugin
 * config overrides it. Checked against `@tanstack/router-plugin` 1.170.0, as installed with `@tanstack/react-router`
 * 1.170.46.
 */
const DEFAULT_CODE_SPLIT_GROUPINGS = [['component'], ['errorComponent'], ['notFoundComponent']];
const defaultBehavior = property(codeSplitting, 'defaultBehavior');
const globalGroupings = defaultBehavior
  ? groupings(defaultBehavior, 'vite.config.ts codeSplittingOptions.defaultBehavior')
  : DEFAULT_CODE_SPLIT_GROUPINGS;

/* The route tree as the generator wrote it to src/routeTree.gen.ts: each route's module and parent. */

type RouteModule = {
  file: string;
  sf: ts.SourceFile;
  id: string;
  options: ts.ObjectLiteralExpression;
  parent?: RouteModule;
  children: RouteModule[];
};

const treeSf = parse(resolve(src, 'routeTree.gen.ts'));
const treeImports = new Map<string, string>();
for (const statement of treeSf.statements) {
  const bindings = ts.isImportDeclaration(statement) ? statement.importClause?.namedBindings : undefined;
  if (!bindings || !ts.isNamedImports(bindings)) continue;
  const file = resolveModule(treeSf, ((statement as ts.ImportDeclaration).moduleSpecifier as ts.StringLiteral).text);
  if (!file?.startsWith(routesDir)) continue;
  for (const element of bindings.elements) treeImports.set(element.name.text, file);
}

function routeModule(file: string): RouteModule {
  const sf = parse(file);
  const route = routeOptions(sf);
  if (!route) throw new Error(`${relative(routesDir, file)}: no createRootRoute or createFileRoute call`);
  return { file: relative(routesDir, file), sf, ...route, children: [] };
}

const routesByName = new Map<string, RouteModule>();
for (const [name, file] of treeImports) {
  if (/__root\.tsx?$/.test(file)) routesByName.set(name, routeModule(file));
}
const rootRoute = [...routesByName.values()][0];

/** `const XRoute = XRouteImport.update({ ..., getParentRoute: () => Parent } as any)` in the generated tree. */
const parentNames = new Map<string, string>();
for (const statement of treeSf.statements) {
  if (!ts.isVariableStatement(statement)) continue;
  for (const decl of statement.declarationList.declarations) {
    const init = decl.initializer && bare(decl.initializer);
    if (!init || !ts.isCallExpression(init) || !isMethodCall(init, 'update') || !ts.isIdentifier(decl.name)) continue;
    const target = (init.expression as ts.PropertyAccessExpression).expression;
    const file = ts.isIdentifier(target) ? treeImports.get(target.text) : undefined;
    const update = init.arguments[0] && bare(init.arguments[0]);
    const getParent = update && ts.isObjectLiteralExpression(update) ? property(update, 'getParentRoute') : undefined;
    const parent = getParent && ts.isArrowFunction(getParent) ? getParent.body : undefined;
    if (!file || !parent || !ts.isIdentifier(parent)) {
      throw new Error(`routeTree.gen.ts: cannot read the route ${decl.name.text}`);
    }
    routesByName.set(decl.name.text, routeModule(file));
    parentNames.set(decl.name.text, parent.text);
  }
}
for (const [name, parentName] of parentNames) {
  const route = routesByName.get(name)!;
  route.parent = routesByName.get(parentName);
  if (!route.parent) throw new Error(`routeTree.gen.ts: ${name} has the unknown parent ${parentName}`);
  route.parent.children.push(route);
}
const routes = [...routesByName.values()];

/**
 * True for the routes the router renders straight below the root, each in a Suspense boundary of its own (`_app`,
 * `login`, `api/$`): the root's children, however deep their path, and the children of such a route that has no
 * component, since its default component is only an `<Outlet />`.
 */
function standsIn(route: RouteModule): boolean {
  const parent = route.parent;
  if (!parent) return false;
  if (parent === rootRoute) return true;
  return standsIn(parent) && property(parent.options, 'component') === undefined;
}

const routerSf = parse(resolve(src, 'router.tsx'));
const routerCall = findCall(routerSf, (call) => isIdentifierCall(call, 'createRouter'));
const routerOptions = routerCall?.arguments[0];

/** The `createStart()` entry: `src/start.ts(x)` unless the plugin config moves it, which the test rejects. */
const startFile = ['start.ts', 'start.tsx'].map((name) => resolve(src, name)).find((path) => existsSync(path));

const SUSPENSE_REASON =
  'It puts the page in a Suspense boundary of its own, which React hydrates after Shell has set data-hydrated, so ' +
  'end-to-end tests would type into a page whose handlers are not live yet. See useMarkHydrated.';

/* Suspense and Activity boundaries written in the app's own components. */

const BOUNDARIES = new Set(['Suspense', 'Activity', 'unstable_Activity']);

/** What a name refers to at the top of `sf`: a declaration, a whole module (namespace import), following app imports. */
const declarationCache = new Map<string, { sf: ts.SourceFile; node: ts.Node } | undefined>();
function declaration(sf: ts.SourceFile, name: string): { sf: ts.SourceFile; node: ts.Node } | undefined {
  const key = `${sf.fileName}#${name}`;
  if (declarationCache.has(key)) return declarationCache.get(key);
  declarationCache.set(key, undefined);
  const follow = (specifier: ts.Expression | undefined, imported: string | undefined) => {
    const file = specifier && ts.isStringLiteral(specifier) ? resolveModule(sf, specifier.text) : undefined;
    if (!file) return undefined;
    return imported === undefined ? { sf: parse(file), node: parse(file) } : declaration(parse(file), imported);
  };
  let found: { sf: ts.SourceFile; node: ts.Node } | undefined;
  for (const statement of sf.statements) {
    const isDefault = ts.canHaveModifiers(statement)
      ? ts.getModifiers(statement)?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)
      : false;
    if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name?.text === name) {
      found = { sf, node: statement };
    } else if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && isDefault) {
      if (name === 'default') found = { sf, node: statement };
    } else if (ts.isExportAssignment(statement) && name === 'default') {
      found = { sf, node: statement };
    } else if (ts.isVariableStatement(statement)) {
      const decl = statement.declarationList.declarations.find((d) => ts.isIdentifier(d.name) && d.name.text === name);
      if (decl) found = { sf, node: decl };
    } else if (ts.isImportDeclaration(statement) && statement.importClause) {
      const { name: defaultName, namedBindings } = statement.importClause;
      if (defaultName?.text === name) found = follow(statement.moduleSpecifier, 'default');
      else if (namedBindings && ts.isNamespaceImport(namedBindings) && namedBindings.name.text === name) {
        found = follow(statement.moduleSpecifier, undefined);
      } else if (namedBindings && ts.isNamedImports(namedBindings)) {
        const element = namedBindings.elements.find((el) => el.name.text === name);
        if (element) found = follow(statement.moduleSpecifier, (element.propertyName ?? element.name).text);
      }
    } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier) {
      const clause = statement.exportClause;
      if (!clause) found = follow(statement.moduleSpecifier, name);
      else if (ts.isNamedExports(clause)) {
        const element = clause.elements.find((el) => el.name.text === name);
        if (element) found = follow(statement.moduleSpecifier, (element.propertyName ?? element.name).text);
      }
    }
    if (found) break;
  }
  declarationCache.set(key, found);
  return found;
}

/**
 * How `sf` refers to React's boundaries: the local names of `Suspense` and `Activity` imported from 'react' (aliases
 * included) or destructured from the module at the top level (`const { Suspense: S } = React`), and the names bound to
 * the whole 'react' module (`import * as React`, `import React`, `const R = React`), whose `.Suspense` and `.Activity`
 * count too.
 */
function reactBoundaryBindings(sf: ts.SourceFile): { names: Set<string>; modules: Set<string> } {
  const names = new Set<string>();
  const modules = new Set<string>();
  for (const statement of sf.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    if (statement.moduleSpecifier.text !== 'react' || !statement.importClause) continue;
    const { name, namedBindings } = statement.importClause;
    if (name) modules.add(name.text);
    if (namedBindings && ts.isNamespaceImport(namedBindings)) modules.add(namedBindings.name.text);
    if (namedBindings && ts.isNamedImports(namedBindings)) {
      for (const el of namedBindings.elements) {
        const imported = (el.propertyName ?? el.name).text;
        if (BOUNDARIES.has(imported)) names.add(el.name.text);
        else if (imported === 'default') modules.add(el.name.text);
      }
    }
  }
  const declarations = sf.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations]);
  for (let grew = true; grew;) {
    grew = false;
    for (const decl of declarations) {
      const init = decl.initializer && unwrapParentheses(decl.initializer);
      if (!init || !ts.isIdentifier(init) || !modules.has(init.text)) continue;
      if (ts.isIdentifier(decl.name) && !modules.has(decl.name.text)) {
        modules.add(decl.name.text);
        grew = true;
      } else if (ts.isObjectBindingPattern(decl.name)) {
        for (const el of decl.name.elements) {
          const key = el.propertyName ?? el.name;
          if (!ts.isIdentifier(key) || !ts.isIdentifier(el.name) || !BOUNDARIES.has(key.text)) continue;
          if (!names.has(el.name.text)) {
            names.add(el.name.text);
            grew = true;
          }
        }
      }
    }
  }
  return { names, modules };
}

function unwrapParentheses(node: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(node) ? unwrapParentheses(node.expression) : node;
}

/**
 * Walks every top-level declaration `start` refers to, transitively, and returns where it first meets React's
 * `<Suspense>` or `<Activity>` (as a tag, `React.Suspense`, an alias or `createElement(Suspense)`). Only names bound to
 * 'react' in the same file count, so an icon or a component of the app that happens to be called `Activity` does not.
 * It follows named, default and namespace imports and re-exports of the app's own modules (`~/`, relative paths). It
 * does not look inside packages (`@mt/shared`, Radix and the rest of node_modules) or modules loaded with a dynamic
 * `import()`, so a boundary rendered there goes unnoticed. One gap is accepted: an app module that re-exports React's
 * boundary (`export { Suspense } from 'react'`) and a component that imports it from there is not flagged.
 */
function findBoundary(start: { sf: ts.SourceFile; node: ts.Node }): string | undefined {
  const seen = new Set<ts.Node>();
  const queue = [start];
  while (queue.length > 0) {
    const { sf, node } = queue.pop()!;
    if (seen.has(node)) continue;
    seen.add(node);
    const react = reactBoundaryBindings(sf);
    let hit: string | undefined;
    const visit = (child: ts.Node): void => {
      if (hit || ts.isTypeNode(child) || ts.isImportDeclaration(child)) return;
      // Reached when a whole module is walked (a namespace import): what it re-exports belongs to it.
      if (ts.isExportDeclaration(child) && child.moduleSpecifier && ts.isStringLiteral(child.moduleSpecifier)) {
        const file = resolveModule(sf, child.moduleSpecifier.text);
        if (file) queue.push({ sf: parse(file), node: parse(file) });
        return;
      }
      if (ts.isPropertyAccessExpression(child) && BOUNDARIES.has(child.name.text)) {
        const object = unwrapParentheses(child.expression);
        if (ts.isIdentifier(object) && react.modules.has(object.text)) {
          hit = `${relative(src, sf.fileName)} uses ${object.text}.${child.name.text}`;
          return;
        }
      }
      if (ts.isIdentifier(child)) {
        const parent = child.parent;
        const isMemberName =
          (ts.isPropertyAccessExpression(parent) && parent.name === child) ||
          (ts.isPropertyAssignment(parent) && parent.name === child) ||
          ts.isJsxAttribute(parent);
        if (isMemberName) return;
        if (react.names.has(child.text)) {
          hit = `${relative(src, sf.fileName)} uses ${child.text} from react`;
          return;
        }
        const target = declaration(sf, child.text);
        if (target && !seen.has(target.node)) queue.push(target);
      }
      ts.forEachChild(child, visit);
    };
    visit(node);
    if (hit) return hit;
  }
  return undefined;
}

describe('useMarkHydrated', () => {
  afterEach(() => {
    delete document.documentElement.dataset.hydrated;
  });

  it('sets the flag only after the effects of everything the component renders', () => {
    const seen: (string | undefined)[] = [];
    function Child() {
      useEffect(() => {
        seen.push(document.documentElement.dataset.hydrated);
      }, []);
      return null;
    }
    function Layout({ children }: { children: ReactNode }) {
      useMarkHydrated();
      return <div>{children}</div>;
    }
    render(
      <Layout>
        <Child />
      </Layout>,
    );
    expect(seen).toEqual([undefined]);
    expect(document.documentElement.dataset.hydrated).toBe('true');
  });

  it('is set by the default error page when a top-level route fails to load', async () => {
    const root = createRootRoute({ component: () => <Outlet /> });
    const broken = createRoute({
      getParentRoute: () => root,
      path: '/login',
      loader: () => {
        throw new Error('Internal error');
      },
      component: () => <h1>Sign in</h1>,
    });
    const router = createRouter({
      routeTree: root.addChildren([broken]),
      history: createMemoryHistory({ initialEntries: ['/login'] }),
      defaultErrorComponent: RouteError,
      defaultNotFoundComponent: NotFound,
    });
    render(<RouterProvider router={router} />);
    await screen.findByRole('heading', { name: 'This page didn’t load' });
    expect(document.documentElement.dataset.hydrated).toBe('true');
  });

  it('is set by the default not-found page', async () => {
    const root = createRootRoute({ component: () => <Outlet /> });
    const router = createRouter({
      routeTree: root.addChildren([createRoute({ getParentRoute: () => root, path: '/login' })]),
      history: createMemoryHistory({ initialEntries: ['/nowhere'] }),
      defaultErrorComponent: RouteError,
      defaultNotFoundComponent: NotFound,
    });
    render(<RouterProvider router={router} />);
    await screen.findByRole('heading', { name: 'Page not found' });
    expect(document.documentElement.dataset.hydrated).toBe('true');
  });

  it('reads the routes from the plugin defaults and an up-to-date route tree', () => {
    expect(startPluginCall, 'vite.config.ts calls tanstackStart()').toBeDefined();
    for (const key of ['srcDirectory', 'start']) {
      expect(isUnset(startPluginOptions, key), `vite.config.ts tanstackStart() must not set ${key}`).toBe(true);
    }
    for (const key of ['entry', 'routesDirectory', 'generatedRouteTree', 'virtualRouteConfig']) {
      expect(isUnset(routerPluginOptions, key), `vite.config.ts tanstackStart() must not set router.${key}`).toBe(true);
    }
    expect(
      isUnset(codeSplitting, 'splitBehavior'),
      'vite.config.ts must not set codeSplittingOptions.splitBehavior: this test cannot evaluate it. Set ' +
        'codeSplitGroupings on the route instead.',
    ).toBe(true);

    expect(rootRoute?.id).toBe('__root__');
    const inTree = new Set(routes.map(({ file }) => file));
    for (const path of routeFiles()) {
      const file = relative(routesDir, path);
      const sf = parse(path);
      const lazy = findCall(
        sf,
        (call) => isIdentifierCall(call, 'createLazyFileRoute') || isIdentifierCall(call, 'createLazyRoute'),
      );
      expect(
        lazy === undefined && !/\.lazy\.tsx?$/.test(file),
        `${file} is a lazy route module. This test does not check lazy routes; put the options in createFileRoute ` +
          'and let the code splitter split them.',
      ).toBe(true);
      if (routeOptions(sf))
        expect(inTree.has(file), `${file} is missing from routeTree.gen.ts; regenerate it`).toBe(true);
    }
    expect(
      findCall(treeSf, (call) => isMethodCall(call, 'lazy')) === undefined,
      'routeTree.gen.ts loads a lazy route module, which this test does not check',
    ).toBe(true);
    expect(routes.filter(standsIn).map(({ file }) => file)).toEqual(
      expect.arrayContaining(['_app.tsx', 'login.tsx', 'index.tsx', 'api/$.ts']),
    );
  });

  it('is called by every component that can stand in for a top-level route', () => {
    const checked: string[] = [];
    for (const route of routes) {
      const { file, sf, id, options } = route;
      if (id !== '__root__' && !standsIn(route)) continue;
      // The root component renders the document around the outlet; the page inside sets the flag.
      const keys =
        id === '__root__'
          ? ['errorComponent', 'notFoundComponent']
          : ['component', 'errorComponent', 'notFoundComponent'];
      for (const key of keys) {
        const expr = property(options, key);
        if (!expr) continue;
        const label = `${file} ${key}`;
        checked.push(label);
        expect(marksHydrated(resolveComponent(sf, expr, label)), `${label} must call useMarkHydrated()`).toBe(true);
      }
    }
    expect(checked).toEqual(
      expect.arrayContaining([
        '__root.tsx errorComponent',
        '_app.tsx component',
        '_app.tsx errorComponent',
        'login.tsx component',
        'forgot-password.tsx component',
        'reset-password.tsx component',
      ]),
    );
  });

  it("is called by the router's default error and not-found pages", () => {
    expect(routerOptions && ts.isObjectLiteralExpression(routerOptions), 'router.tsx calls createRouter({...})').toBe(
      true,
    );
    const options = routerOptions as ts.ObjectLiteralExpression;
    for (const key of ['defaultErrorComponent', 'defaultNotFoundComponent', 'defaultComponent']) {
      const expr = property(options, key);
      if (!expr && key === 'defaultComponent') continue;
      expect(expr, `router.tsx sets ${key}`).toBeDefined();
      const label = `router.tsx ${key}`;
      expect(marksHydrated(resolveComponent(routerSf, expr!, label)), `${label} must call useMarkHydrated()`).toBe(
        true,
      );
    }
  });

  it('is not undercut by a Suspense boundary the router puts below a top-level route', () => {
    const nested = routes.filter((route) => route !== rootRoute && !standsIn(route));
    expect(nested.map(({ file }) => file)).toContain('_app/dashboard.tsx');
    for (const { file, options } of nested) {
      expect(isUnset(options, 'pendingComponent'), `${file} must not set pendingComponent. ${SUSPENSE_REASON}`).toBe(
        true,
      );
      const wrap = property(options, 'wrapInSuspense');
      const noWrap = isLiteral(wrap, ts.SyntaxKind.FalseKeyword);
      expect(wrap === undefined || noWrap, `${file} must not set wrapInSuspense. ${SUSPENSE_REASON}`).toBe(true);
      const ssr = property(options, 'ssr');
      expect(
        ssr === undefined || isLiteral(ssr, ts.SyntaxKind.TrueKeyword),
        `${file} sets ssr to something other than \`true\`: false, 'data-only', a function, or a value this test ` +
          `cannot read. ${SUSPENSE_REASON}`,
      ).toBe(true);

      // A code-split error component is a lazy component, and Match wraps any route whose errorComponent has a
      // `preload` in Suspense, whether or not an error happened. This and the pendingComponent, wrapInSuspense and
      // ssr rules above follow the Suspense conditions in `Match.tsx` of `@tanstack/react-router` 1.170.46.
      const error = property(options, 'errorComponent');
      if (error === undefined || isLiteral(error, ts.SyntaxKind.FalseKeyword) || noWrap) continue;
      const own = property(options, 'codeSplitGroupings');
      const split = (own ? groupings(own, `${file} codeSplitGroupings`) : globalGroupings).flat();
      expect(
        split.includes('errorComponent'),
        `${file} has an errorComponent that the code splitter splits off. Keep it with the route chunk, e.g. ` +
          `codeSplitGroupings: [['component']]. ${SUSPENSE_REASON}`,
      ).toBe(false);
    }

    const options = routerOptions as ts.ObjectLiteralExpression;
    expect(
      isUnset(options, 'defaultPendingComponent'),
      `router.tsx must not set defaultPendingComponent. ${SUSPENSE_REASON}`,
    ).toBe(true);
    if (startFile) {
      const startSf = parse(startFile);
      let defaultSsr: ts.Expression | undefined;
      const visit = (node: ts.Node) => {
        if (ts.isObjectLiteralExpression(node)) defaultSsr ??= property(node, 'defaultSsr');
        ts.forEachChild(node, visit);
      };
      visit(startSf);
      expect(
        defaultSsr === undefined || isLiteral(defaultSsr, ts.SyntaxKind.TrueKeyword),
        `${relative(src, startFile)} sets createStart's defaultSsr to something other than true. ${SUSPENSE_REASON}`,
      ).toBe(true);
    }
  });

  // The longer timeout is for load: parsing and walking every app module the pages reach is synchronous CPU work,
  // which a busy machine or runner stretches past the 5 s default.
  it('is not undercut by a Suspense boundary inside a page', { timeout: 30_000 }, () => {
    const starts: { label: string; sf: ts.SourceFile; expr: ts.Expression }[] = [];
    for (const { file, sf, options } of routes) {
      // The root component renders the document around every page, above the components that set the flag.
      const keys = file.startsWith('__root.') ? [] : ['component'];
      for (const key of [...keys, 'errorComponent', 'notFoundComponent']) {
        const expr = property(options, key);
        if (expr) starts.push({ label: `${file} ${key}`, sf, expr });
      }
    }
    const options = routerOptions as ts.ObjectLiteralExpression;
    for (const key of ['defaultErrorComponent', 'defaultNotFoundComponent', 'defaultComponent']) {
      const expr = property(options, key);
      if (expr) starts.push({ label: `router.tsx ${key}`, sf: routerSf, expr });
    }
    expect(starts.map(({ label }) => label)).toContain('_app/dashboard.tsx component');
    for (const { label, sf, expr } of starts) {
      const hit = findBoundary({ sf, node: expr });
      expect(hit, `${label} reaches a Suspense or Activity boundary: ${hit}. ${SUSPENSE_REASON}`).toBeUndefined();
    }
  });
});
