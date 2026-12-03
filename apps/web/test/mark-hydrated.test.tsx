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

const src = resolve(process.cwd(), 'src');
const routesDir = resolve(src, 'routes');

/** Every route module under `src/routes`, nested folders included. */
function routeFiles(dir = routesDir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(dir, entry.name);
    if (entry.isDirectory()) return routeFiles(path);
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.gen.ts') ? [path] : [];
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

function findCall(sf: ts.SourceFile, test: (call: ts.CallExpression) => boolean): ts.CallExpression | undefined {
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

/** The options object of the module's `createRootRoute({...})` or `createFileRoute('/id')({...})`, with the id. */
function routeOptions(sf: ts.SourceFile): { id: string; options: ts.ObjectLiteralExpression } | undefined {
  const call = findCall(
    sf,
    (call) =>
      isIdentifierCall(call, 'createRootRoute') ||
      (ts.isCallExpression(call.expression) && isIdentifierCall(call.expression, 'createFileRoute')),
  );
  if (!call) return undefined;
  const options = call.arguments[0];
  if (!options || !ts.isObjectLiteralExpression(options)) return undefined;
  if (isIdentifierCall(call, 'createRootRoute')) return { id: '__root__', options };
  const idArg = (call.expression as ts.CallExpression).arguments[0];
  if (!idArg || !ts.isStringLiteral(idArg)) throw new Error(`${sf.fileName}: createFileRoute without a string id`);
  return { id: idArg.text, options };
}

function property(options: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
  for (const prop of options.properties) {
    if (ts.isPropertyAssignment(prop) && ts.isIdentifier(prop.name) && prop.name.text === name) return prop.initializer;
    if (ts.isShorthandPropertyAssignment(prop) && prop.name.text === name) return prop.name;
  }
  return undefined;
}

type Component = { sf: ts.SourceFile; fn: ts.FunctionLikeDeclaration; name: string };

function resolveModule(from: ts.SourceFile, specifier: string): string | undefined {
  let base: string;
  if (specifier.startsWith('~/')) base = resolve(src, specifier.slice(2));
  else if (specifier.startsWith('.')) base = resolve(dirname(from.fileName), specifier);
  else return undefined;
  return ['.tsx', '.ts', '/index.tsx', '/index.ts'].map((ext) => base + ext).find((path) => existsSync(path));
}

/** Finds the function a component name refers to in `sf`, following imports from the app's own modules. */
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

const routeModules = routeFiles()
  .map((file) => ({ file: relative(routesDir, file), sf: parse(file), route: routeOptions(parse(file)) }))
  .filter((module) => module.route !== undefined)
  .map(({ file, sf, route }) => ({ file, sf, ...route! }));

/** `/_app`, `/login`, `/`: the routes the router hydrates in their own Suspense boundary below the root. */
const isTopLevel = (id: string) => id !== '__root__' && id.split('/').filter(Boolean).length <= 1;

const routerSf = parse(resolve(src, 'router.tsx'));
const routerCall = findCall(routerSf, (call) => isIdentifierCall(call, 'createRouter'));
const routerOptions = routerCall?.arguments[0];

/** Options that give a route its own Suspense boundary, which React hydrates after the shell has set the flag. */
const SUSPENSE_OPTIONS = ['pendingComponent', 'wrapInSuspense', 'ssr'];
const ROUTER_SUSPENSE_OPTIONS = ['defaultPendingComponent', 'defaultSsr'];
const SUSPENSE_REASON =
  'It puts the page in a Suspense boundary of its own, which React hydrates after Shell has set data-hydrated, so ' +
  'end-to-end tests would type into a page whose handlers are not live yet. See useMarkHydrated.';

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

  it('is called by every component that can stand in for a top-level route', () => {
    const checked: string[] = [];
    for (const { file, sf, id, options } of routeModules) {
      if (id !== '__root__' && !isTopLevel(id)) continue;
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

  it('is not undercut by a Suspense boundary below a top-level route', () => {
    const nested = routeModules.filter(({ id }) => id !== '__root__' && !isTopLevel(id));
    expect(nested.map(({ file }) => file)).toContain('_app/dashboard.tsx');
    for (const { file, options } of nested) {
      for (const key of SUSPENSE_OPTIONS) {
        expect(property(options, key) === undefined, `${file} must not set ${key}. ${SUSPENSE_REASON}`).toBe(true);
      }
    }
    const options = routerOptions as ts.ObjectLiteralExpression;
    for (const key of ROUTER_SUSPENSE_OPTIONS) {
      expect(property(options, key) === undefined, `router.tsx must not set ${key}. ${SUSPENSE_REASON}`).toBe(true);
    }
  });
});
