'use strict';
// Read decorators and DTO types rather than guessing routes from filenames.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const backend = path.resolve(__dirname, '../..');
const output = path.join(backend, 'postman');
function files(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory()
        ? files(path.join(dir, e.name))
        : [path.join(dir, e.name)],
    );
}
function decorators(node) {
  return (ts.getDecorators(node) || []).map((d) => {
    const c = d.expression;
    return {
      name: c.expression?.getText(),
      args: c.arguments ? [...c.arguments] : [],
    };
  });
}
function literal(node) {
  if (!node) return '';
  if (ts.isStringLiteral(node)) return node.text;
  return (
    {
      ACTIVITY_IMAGE_ROUTE: 'api/activity-images',
      POST_IMAGE_ROUTE: 'api/post-images',
    }[node.getText()] ?? node.getText()
  );
}
function discover() {
  const routes = [],
    dtos = {};
  for (const file of files(path.join(backend, 'src')).filter((f) =>
    /(?:controller|dto)\.ts$/.test(f),
  )) {
    const source = ts.createSourceFile(
      file,
      fs.readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    );
    for (const cls of source.statements.filter(ts.isClassDeclaration)) {
      const cd = decorators(cls),
        controller = cd.find((d) => d.name === 'Controller');
      if (!controller) {
        const fields = cls.members
          .filter(ts.isPropertyDeclaration)
          .map((p) => ({
            name: p.name.getText(source),
            type: p.type?.getText(source),
            optional:
              !!p.questionToken ||
              decorators(p).some((d) => /Optional|Clearable/.test(d.name)),
            rules: decorators(p)
              .filter((d) => !/^Api/.test(d.name))
              .map(
                (d) =>
                  `${d.name}(${d.args.map((a) => a.getText(source)).join(', ')})`,
              )
              .join('; '),
          }));
        dtos[cls.name.text] = {
          file: path.relative(backend, file).replaceAll('\\', '/'),
          fields,
          extends:
            cls.heritageClauses?.map((h) => h.getText(source)).join(' ') || '',
        };
        continue;
      }
      for (const method of cls.members.filter(ts.isMethodDeclaration)) {
        const md = decorators(method),
          verb = md.find((d) =>
            [
              'Get',
              'Post',
              'Patch',
              'Delete',
              'Put',
              'Head',
              'Options',
            ].includes(d.name),
          );
        if (!verb) continue;
        const routePath =
          '/' +
          [literal(controller.args[0]), literal(verb.args[0])]
            .filter(Boolean)
            .join('/');
        const params = method.parameters.flatMap((p) =>
          decorators(p)
            .filter((d) =>
              ['Body', 'Param', 'Query', 'UploadedFile'].includes(d.name),
            )
            .map((d) => ({
              in: d.name,
              name: literal(d.args[0]),
              type: p.type?.getText(source),
            })),
        );
        const guarded = [...cd, ...md].some((d) => d.name === 'UseGuards');
        const status = md.find((d) => d.name === 'HttpCode');
        const httpCode = status
          ? { 'HttpStatus.NO_CONTENT': 204, 'HttpStatus.OK': 200 }[
              literal(status.args[0])
            ] || Number(literal(status.args[0]))
          : verb.name === 'Post'
            ? 201
            : 200;
        const codes = {
          ApiBadRequestResponse: 400,
          ApiUnauthorizedResponse: 401,
          ApiForbiddenResponse: 403,
          ApiNotFoundResponse: 404,
          ApiConflictResponse: 409,
          ApiPayloadTooLargeResponse: 413,
          ApiServiceUnavailableResponse: 503,
        };
        const errors = [
          ...new Set([...cd, ...md].map((d) => codes[d.name]).filter(Boolean)),
        ];
        if (
          params.some(
            (p) =>
              p.in === 'Param' && p.name !== 'fileName' && p.name !== 'tag',
          ) ||
          params.some((p) => p.in === 'Body' || p.in === 'Query')
        )
          errors.push(400);
        if (cls.name.text === 'AuthController')
          errors.push(
            ...(method.name.getText(source) === 'register'
              ? [409]
              : method.name.getText(source) === 'login'
                ? [401, 403]
                : []),
          );
        if (cls.name.text === 'CommentsController' && verb.name === 'Patch')
          errors.push(400, 403);
        const handlerName = `${cls.name.text}.${method.name.getText(source)}`;
        const interaction = [
          'PostsController.addComment',
          'PostsController.like',
          'PostsController.unlike',
        ].includes(handlerName);
        const clone = handlerName === 'PublicItinerariesController.clone';
        const owner =
          guarded && routePath.includes(':id') && !interaction && !clone;
        routes.push({
          key: `${verb.name.toUpperCase()} ${routePath}`,
          method: verb.name.toUpperCase(),
          path: routePath,
          module: file.includes(`${path.sep}auth${path.sep}`)
            ? 'Auth'
            : file.includes(`${path.sep}blog${path.sep}`)
              ? 'Blog'
              : file.includes(`${path.sep}itineraries${path.sep}`)
                ? 'Itineraries'
                : 'Application',
          controller: cls.name.text,
          handler: method.name.getText(source),
          file: path.relative(backend, file).replaceAll('\\', '/'),
          params,
          guarded,
          auth: guarded
            ? 'access_token cookie; active session; role=user' +
              (clone
                ? '; source public and non-hidden (ownership not required)'
                : interaction
                  ? '; published, viewable post (ownership not required)'
                  : owner
                    ? '; resource owner' +
                      (handlerName === 'PostsController.attachItinerary'
                        ? '; attached itinerary also owned'
                        : '')
                    : '')
            : (/Image|findOne/.test(
                  cls.name.text + method.name.getText(source),
                ) &&
                  file.includes(`${path.sep}blog${path.sep}`)) ||
                cls.name.text === 'ActivityImagesController'
              ? 'Optional cookie: public content or owner/admin; inaccessible content returns 404'
              : 'Public',
          status: httpCode,
          errors: [...new Set(errors)].sort(),
        });
      }
    }
  }
  if (new Set(routes.map((r) => r.key)).size !== routes.length)
    throw new Error('Duplicate route');
  return { routes, dtos };
}
module.exports = { discover, backend, output, files };
