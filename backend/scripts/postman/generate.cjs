'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { discover, backend, output } = require('./routes.cjs');
try {
  execFileSync('git', ['merge-base', '--is-ancestor', 'develop', 'HEAD'], {
    cwd: backend,
    stdio: 'pipe',
  });
  execFileSync('git', ['diff', '--quiet', 'develop', '--', 'src'], {
    cwd: backend,
    stdio: 'pipe',
  });
} catch {
  throw new Error(
    'Generate from updated develop or a branch based on it whose backend/src matches develop.',
  );
}
const { routes, dtos } = discover();
fs.mkdirSync(output, { recursive: true });
const byHandler = new Map(
  routes.map((r) => [`${r.controller}.${r.handler}`, r]),
);
const scenarios = [];
const folders = [];
const variables = [
  'userId',
  'itineraryId',
  'cloneId',
  'dayId',
  'secondDayId',
  'activityId',
  'activityImageId',
  'activityFileName',
  'budgetId',
  'transportId',
  'postId',
  'commentId',
  'postImageId',
  'postFileName',
];
const script = (listen, code) => ({
  listen,
  script: { type: 'text/javascript', exec: code.split('\n') },
});
const check = (label, expression) =>
  `pm.test(${JSON.stringify(label)}, () => { pm.expect(${expression}).to.eql(true); });`;
const capture = (variable, expression) =>
  `pm.test('Capture ${variable}', () => { const value = ${expression}; pm.expect(value).to.match(/^[a-f0-9]{24}$/); pm.collectionVariables.set('${variable}', value); pm.variables.set('${variable}', value); });`;
const page = check(
  'Pagination contract',
  'Array.isArray(j.items) && j.page === 1 && j.pageSize === 10 && typeof j.total === "number" && typeof j.totalPages === "number"',
);
const contains = (variable, list = 'j.items') =>
  check(
    `Contains ${variable}`,
    `${list}.some(x => x.id === pm.variables.get('${variable}'))`,
  );
function folder(name) {
  const f = { name, item: [] };
  folders.push(f);
  return f;
}
function request(f, handler, name, options = {}) {
  const route = byHandler.get(handler);
  if (!route) throw new Error(`Unknown handler ${handler}`);
  const mapping = {
    id:
      route.controller === 'AuthorsController'
        ? 'userId'
        : route.path.startsWith('/api/comments')
          ? 'commentId'
          : route.path.startsWith('/api/posts')
            ? 'postId'
            : route.path.startsWith('/api/activities')
              ? 'activityId'
              : route.path.startsWith('/api/budgets')
                ? 'budgetId'
                : route.path.startsWith('/api/transport-costs')
                  ? 'transportId'
                  : 'itineraryId',
    dayId: 'dayId',
    imageId: route.module === 'Blog' ? 'postImageId' : 'activityImageId',
    fileName: route.module === 'Blog' ? 'postFileName' : 'activityFileName',
    tag: 'testTag',
  };
  const substitutions = {
    ...Object.fromEntries(
      Object.entries(mapping).map(([k, v]) => [k, `{{${v}}}`]),
    ),
    ...options.params,
  };
  const requestPath = route.path.replace(
    /:([\w]+)/g,
    (_, key) => substitutions[key],
  );
  const query = Object.entries(options.query || {}).map(([key, value]) => ({
    key,
    value: String(value),
  }));
  const rawUrl =
    '{{baseUrl}}' +
    requestPath +
    (query.length
      ? '?' + query.map((q) => `${q.key}=${q.value}`).join('&')
      : '');
  const status = options.status ?? route.status;
  const auth =
    options.actor === 'guest'
      ? 'invalid-test-session'
      : options.actor === 'role'
        ? '{{roleAccessToken}}'
        : options.actor === 'other'
          ? '{{otherAccessToken}}'
          : options.actor === 'revoked'
            ? '{{revokedAccessToken}}'
            : '{{accessToken}}';
  const headers = [
    { key: 'Accept', value: options.binary ? 'image/png' : 'application/json' },
  ];
  // Disable the jar per request to prevent guest/role probes inheriting another actor's cookie.
  headers.push({ key: 'Cookie', value: `access_token=${auth}` });
  let body;
  if (options.body !== undefined) {
    headers.push({ key: 'Content-Type', value: 'application/json' });
    body = {
      mode: 'raw',
      raw: JSON.stringify(options.body, null, 2),
      options: { raw: { language: 'json' } },
    };
  }
  if (options.upload)
    body = {
      mode: 'formdata',
      formdata: [
        { key: 'image', type: 'file', src: 'postman/fixtures/pixel.png' },
      ],
    };
  const code = [
    `pm.test('HTTP ${status}', () => pm.response.to.have.status(${status}));`,
  ];
  if (status === 204)
    code.push(
      `pm.test('Empty response', () => pm.expect(pm.response.text()).to.eql(''));`,
    );
  else if (options.binary)
    code.push(
      `pm.test('PNG served safely', () => { pm.expect(pm.response.headers.get('Content-Type')).to.include('image/png'); pm.expect(pm.response.headers.get('Cache-Control')).to.eql('no-store'); pm.expect(pm.response.headers.get('X-Content-Type-Options')).to.eql('nosniff'); pm.expect(pm.response.responseSize).to.be.above(0); });`,
    );
  else if (handler === 'AppController.getHello')
    code.push(
      `pm.test('Application response', () => pm.expect(pm.response.text()).to.eql('Hello World!'));`,
    );
  else {
    code.push(
      `pm.test('JSON content type', () => pm.expect(pm.response.headers.get('Content-Type')).to.include('application/json'));`,
      'const j = pm.response.json();',
    );
    if (status >= 400)
      code.push(
        check(
          'Nest error contract',
          `j.statusCode === ${status} && (typeof j.message === 'string' || Array.isArray(j.message))`,
        ),
      );
  }
  if (options.test) code.push(options.test);
  const id = crypto
    .createHash('md5')
    .update(f.name + name)
    .digest('hex');
  const item = {
    id,
    name,
    request: {
      method: route.method,
      header: headers,
      url: {
        raw: rawUrl,
        host: ['{{baseUrl}}'],
        path: requestPath.slice(1).split('/'),
        ...(query.length ? { query } : {}),
      },
      ...(body ? { body } : {}),
      description: `${route.key}\n${route.controller}.${route.handler}\n${route.auth}\nExpected ${status}. ${options.note || ''}`,
    },
    protocolProfileBehavior: { disableCookies: true },
    event: [script('test', code.join('\n'))],
  };
  if (options.pre) item.event.unshift(script('prerequest', options.pre));
  f.item.push(item);
  scenarios.push({
    id,
    name,
    route: route.key,
    expectedStatus: status,
    kind: status < 400 ? 'success + assertions' : `negative ${status}`,
    folder: f.name,
  });
  return item;
}
const app = folder('00 Application and sandbox check');
request(app, 'AppController.getHello', 'Verify isolated test server', {
  test: `pm.test('Dedicated database sandbox handshake', () => { pm.expect(pm.response.headers.get('X-Postman-Test-Sandbox')).to.eql(pm.environment.get('sandboxKey')); pm.variables.set('sandboxVerified', pm.environment.get('sandboxKey')); });`,
  pre: `pm.variables.unset('sandboxVerified');
const runId = pm.variables.replaceIn('{{$guid}}');
pm.variables.set('runId', runId);
pm.variables.set('testEmail', 'postman-' + runId + '@example.test');
pm.variables.set('testPassword', 'Travel9!' + runId);
pm.variables.set('testTag', 'postman');
['accessToken', 'roleAccessToken', 'otherAccessToken', 'revokedAccessToken', ${variables.map((v) => JSON.stringify(v)).join(', ')}].forEach(k => pm.variables.set(k, ''));`,
});
const auth = folder('01 Auth');
const registration = {
  name: 'Postman {{runId}}',
  email: '{{testEmail}}',
  password: '{{testPassword}}',
  termsAccepted: true,
  privacyAccepted: true,
};
const login = { email: '{{testEmail}}', password: '{{testPassword}}' };
request(auth, 'AuthController.register', 'Register unique traveller', {
  body: registration,
  test:
    capture('userId', 'j.user.id') +
    '\n' +
    check(
      'Safe registration response',
      `j.user.email === pm.variables.get('testEmail') && j.user.role === 'user' && j.user.status === 'active' && !('passwordHash' in j.user) && !('password' in j.user)`,
    ),
});
request(auth, 'AuthController.register', 'Duplicate email conflicts', {
  body: registration,
  status: 409,
});
request(auth, 'AuthController.register', 'Reject invalid registration', {
  body: {
    ...registration,
    email: 'invalid',
    password: 'x',
    termsAccepted: false,
    privacyAccepted: false,
  },
  status: 400,
});
request(auth, 'AuthController.login', 'Reject incorrect credentials', {
  body: { ...login, password: 'Incorrect9!' },
  status: 401,
});
const loginTest = (variable) =>
  `pm.test('Login sets access and refresh cookies', () => {
  const cookies = pm.response.headers.all().filter(h => h.key.toLowerCase() === 'set-cookie').map(h => h.value);
  const access = cookies.find(c => c.startsWith('access_token='));
  const refresh = cookies.find(c => c.startsWith('refresh_token='));
  pm.expect(access).to.include('HttpOnly'); pm.expect(access).to.include('Path=/');
  pm.expect(refresh).to.include('HttpOnly'); pm.expect(refresh).to.include('Path=/api/auth');
  pm.variables.set('${variable}', access.split(';')[0].slice('access_token='.length));
});\n` +
  check(
    'No tokens or password hashes in login JSON',
    `!('accessToken' in j) && !('refreshToken' in j) && !('passwordHash' in j.user)`,
  );
request(
  auth,
  'AuthController.login',
  'Login traveller using real session cookies',
  { body: login, test: loginTest('accessToken') },
);
request(
  auth,
  'AuthController.login',
  'Login seeded non-traveller for 403 probes',
  {
    body: { email: '{{roleEmail}}', password: '{{rolePassword}}' },
    test: loginTest('roleAccessToken'),
  },
);

const itn = folder('02 Itineraries');
const trip = {
  title: 'Postman {{runId}}',
  countries: ['EG', 'FR'],
  startDate: '2026-12-01',
};
const day = { cityId: 'cairo', notes: 'Arrival', position: 1 };
const activity = {
  name: 'Museum',
  description: 'Test visit',
  time: '09:00',
  cost: { amount: 100, currency: 'EGP' },
};
const budget = {
  category: 'food',
  amount: 50,
  currency: 'EGP',
  note: 'Test meal',
};
const transport = {
  mode: 'flight',
  fromCityId: 'cairo',
  toCityId: 'paris',
  dayId: '{{dayId}}',
  amount: 200,
  currency: 'EGP',
  note: 'Test flight',
};
request(itn, 'ItinerariesController.create', 'Create private itinerary', {
  body: trip,
  test:
    capture('itineraryId', 'j.id') +
    '\n' +
    check(
      'Private with no days',
      `j.visibility === 'private' && j.days.length === 0 && j.startDate === '2026-12-01' && j.countries.join(',') === 'EG,FR'`,
    ),
});
request(itn, 'ItinerariesController.findMine', 'List my private itineraries', {
  query: { page: 1, visibility: 'private' },
  test: page + '\n' + contains('itineraryId'),
});
request(itn, 'ItinerariesController.findOne', 'Read created itinerary', {
  test: check(
    'Created itinerary persisted',
    `j.id === pm.variables.get('itineraryId') && j.title === 'Postman ' + pm.variables.get('runId')`,
  ),
});
request(
  itn,
  'PublicItinerariesController.findPublic',
  'Private itinerary is unavailable publicly',
  { status: 404, actor: 'guest' },
);
request(itn, 'ItineraryDaysController.addDay', 'Add first day', {
  body: day,
  test:
    capture('dayId', 'j.days[0].id') +
    '\n' +
    check(
      'Derived day number and date',
      `j.days.length === 1 && j.days[0].dayNumber === 1 && j.days[0].date === '2026-12-01' && j.days[0].cityId === 'cairo'`,
    ),
});
request(itn, 'ItinerariesController.findOne', 'Verify day was persisted', {
  test: contains('dayId', 'j.days'),
});
request(itn, 'ItineraryDaysController.addDay', 'Add second day', {
  body: { cityId: 'paris', notes: 'Paris' },
  test:
    capture('secondDayId', 'j.days[1].id') +
    '\n' +
    check(
      'Two dated days',
      `j.days.length === 2 && j.days[1].date === '2026-12-02'`,
    ),
});
request(itn, 'ItineraryDaysController.updateDay', 'Update first day notes', {
  body: { notes: 'Updated by Postman' },
  test: check(
    'Updated notes in mutation result',
    `j.days.find(d => d.id === pm.variables.get('dayId')).notes === 'Updated by Postman'`,
  ),
});
request(itn, 'ItinerariesController.findOne', 'Verify day update persisted', {
  test: check(
    'Updated notes persisted',
    `j.days.find(d => d.id === pm.variables.get('dayId')).notes === 'Updated by Postman'`,
  ),
});
request(itn, 'ItineraryDaysController.reorderDay', 'Move Paris day to front', {
  body: { dayId: '{{secondDayId}}', newPosition: 1 },
  test: check(
    'Reorder renumbers and dates',
    `j.days[0].id === pm.variables.get('secondDayId') && j.days[0].dayNumber === 1 && j.days[0].date === '2026-12-01' && j.days[1].id === pm.variables.get('dayId')`,
  ),
});
request(
  itn,
  'ItinerariesController.update',
  'Reject removal of a country still in use',
  { body: { countries: ['EG'] }, status: 409 },
);
request(
  itn,
  'ItineraryDaysController.addDay',
  'Reject a seeded city outside trip countries',
  { body: { cityId: 'dubai' }, status: 409 },
);
request(itn, 'ActivitiesController.create', 'Create activity with cost', {
  body: activity,
  test:
    capture('activityId', 'j.id') +
    '\n' +
    check(
      'Activity contract',
      `j.dayId === pm.variables.get('dayId') && j.time === '09:00' && j.cost.amount === 100 && Array.isArray(j.images)`,
    ),
});
request(itn, 'ActivitiesController.update', 'Update activity and clear time', {
  body: { name: 'Updated museum', time: null },
  test: check(
    'Activity update and nullable clearing',
    `j.name === 'Updated museum' && j.time === null && j.cost.amount === 100`,
  ),
});
request(itn, 'ActivitiesController.addImage', 'Upload activity PNG', {
  upload: true,
  test:
    capture('activityImageId', 'j.images[0].id') +
    `\npm.variables.set('activityFileName', j.images[0].url.split('/').pop());\n` +
    check(
      'Image contract',
      `j.id === pm.variables.get('activityId') && j.images[0].mimeType === 'image/png' && j.images[0].size > 0`,
    ),
});
request(
  itn,
  'ActivityImagesController.getImage',
  'Read private activity image as owner',
  { binary: true },
);
request(
  itn,
  'ActivityImagesController.getImage',
  'Private activity image hidden from guest',
  { actor: 'guest', status: 404 },
);
request(itn, 'BudgetEntriesController.create', 'Create food budget', {
  body: budget,
  test:
    capture('budgetId', 'j.id') +
    '\n' +
    check(
      'Budget contract',
      `j.category === 'food' && j.amount === 50 && j.currency === 'EGP' && j.dayId === pm.variables.get('dayId')`,
    ),
});
request(itn, 'BudgetEntriesController.update', 'Update food budget', {
  body: { amount: 75 },
  test: check('Budget update result', 'j.amount === 75'),
});
request(
  itn,
  'TransportCostsController.create',
  'Create intercity transport cost',
  {
    body: transport,
    test:
      capture('transportId', 'j.id') +
      '\n' +
      check(
        'Transport contract',
        `j.fromCityId === 'cairo' && j.toCityId === 'paris' && j.amount === 200 && j.dayId === pm.variables.get('dayId')`,
      ),
  },
);
request(itn, 'TransportCostsController.update', 'Update transport amount', {
  body: { amount: 250 },
  test: check('Transport update result', 'j.amount === 250'),
});
request(
  itn,
  'ItinerariesController.findOne',
  'Verify persisted child records',
  {
    test: check(
      'Updated children persisted',
      `j.days.find(d => d.id === pm.variables.get('dayId')).activities.some(a => a.id === pm.variables.get('activityId') && a.name === 'Updated museum' && a.time === null) && j.days.find(d => d.id === pm.variables.get('dayId')).budgetEntries.some(b => b.id === pm.variables.get('budgetId') && b.amount === 75) && j.days.find(d => d.id === pm.variables.get('dayId')).transportCosts.some(t => t.id === pm.variables.get('transportId') && t.amount === 250)`,
    ),
  },
);
request(
  itn,
  'BudgetSummaryController.getSummary',
  'Verify same-currency totals',
  {
    query: { currency: 'EGP' },
    test: check(
      'Budget arithmetic',
      `j.total === 425 && j.byCategory.food === 75 && j.byCategory.activities === 100 && j.byCategory.intercity_transport === 250 && j.byDay.reduce((s,d) => s+d.total,0) === 425 && j.exchangeRates === null`,
    ),
  },
);
request(
  itn,
  'BudgetSummaryController.getSummary',
  'Verify conversion using seeded deterministic rates',
  {
    query: { currency: 'USD' },
    test: check(
      'Converted arithmetic and rate metadata',
      `j.total === 8.5 && j.currency === 'USD' && j.exchangeRates.used.EGP === 0.02 && j.exchangeRates.stale === false`,
    ),
  },
);
request(itn, 'ItinerariesController.update', 'Publish itinerary', {
  body: { visibility: 'public' },
  test: check('Published', `j.visibility === 'public'`),
});
request(
  itn,
  'PublicItinerariesController.search',
  'Guest searches public itineraries with all filters',
  {
    actor: 'guest',
    query: {
      q: '{{runId}}',
      country: 'EG',
      city: 'cairo',
      minDays: 2,
      maxDays: 2,
      page: 1,
    },
    test: page + '\n' + contains('itineraryId'),
  },
);
request(
  itn,
  'PublicItinerariesController.findPublic',
  'Guest reads public itinerary and author',
  {
    actor: 'guest',
    test: check(
      'Public detail contract',
      `j.id === pm.variables.get('itineraryId') && j.author.id === pm.variables.get('userId') && j.days.length === 2`,
    ),
  },
);
request(
  itn,
  'ActivityImagesController.getImage',
  'Public activity image is readable by guest',
  { actor: 'guest', binary: true },
);
request(
  itn,
  'PublicItinerariesController.clone',
  'Clone public itinerary with children',
  {
    test:
      capture('cloneId', 'j.id') +
      '\n' +
      check(
        'Independent private clone with attribution',
        `j.id !== pm.variables.get('itineraryId') && j.visibility === 'private' && j.clonedFrom.itineraryId === pm.variables.get('itineraryId') && j.days.length === 2 && j.days.every(d => ![pm.variables.get('dayId'),pm.variables.get('secondDayId')].includes(d.id)) && j.days.flatMap(d => d.activities).length === 1 && j.days.flatMap(d => d.budgetEntries).length === 1 && j.days.flatMap(d => d.transportCosts).length === 1`,
      ),
  },
);

const blog = folder('03 Blog');
const post = {
  title: 'Postman {{runId}}',
  body: 'Isolated travel story',
  tags: ['Postman', 'postman', 'egypt'],
  status: 'draft',
};
request(blog, 'PostsController.create', 'Create draft post', {
  body: post,
  test:
    capture('postId', 'j.id') +
    '\n' +
    check(
      'Draft defaults and normalized tags',
      `j.status === 'draft' && j.tags.join(',') === 'postman,egypt' && j.likeCount === 0 && j.commentCount === 0`,
    ),
});
request(blog, 'PostsController.findMine', 'List own draft posts', {
  query: { page: 1, status: 'draft' },
  test: page + '\n' + contains('postId'),
});
request(blog, 'PostsController.findOne', 'Guest cannot read draft', {
  actor: 'guest',
  status: 404,
});
request(blog, 'PostsController.addImage', 'Upload post PNG', {
  upload: true,
  test:
    capture('postImageId', 'j.images[0].id') +
    `\npm.variables.set('postFileName', j.images[0].url.split('/').pop());\n` +
    check(
      'Post image contract',
      `j.postId === pm.variables.get('postId') && j.images[0].mimeType === 'image/png'`,
    ),
});
request(
  blog,
  'PostImageFilesController.getImage',
  'Read draft image as owner',
  { binary: true },
);
request(
  blog,
  'PostImageFilesController.getImage',
  'Guest cannot read draft image',
  { actor: 'guest', status: 404 },
);
request(blog, 'PostsController.update', 'Publish edited post', {
  body: { title: 'Updated Postman {{runId}}', status: 'published' },
  test: check(
    'Published post result',
    `j.status === 'published' && j.title === 'Updated Postman ' + pm.variables.get('runId')`,
  ),
});
request(
  blog,
  'PostsController.attachItinerary',
  'Attach own public itinerary',
  {
    body: { itineraryId: '{{itineraryId}}' },
    test: check(
      'Attached itinerary',
      `j.itinerary.id === pm.variables.get('itineraryId')`,
    ),
  },
);
request(
  blog,
  'PostsController.findOne',
  'Guest verifies published post and attachment',
  {
    actor: 'guest',
    query: { commentsPage: 1 },
    test: check(
      'Published detail contract',
      `j.title === 'Updated Postman ' + pm.variables.get('runId') && j.author.id === pm.variables.get('userId') && j.itinerary.id === pm.variables.get('itineraryId') && Array.isArray(j.comments.items) && j.images.length === 1`,
    ),
  },
);
request(blog, 'PostsController.list', 'Search published posts', {
  actor: 'guest',
  query: { q: '{{runId}}', tag: 'postman', sort: 'popular', page: 1 },
  test: page + '\n' + contains('postId'),
});
request(blog, 'TagsController.listByTag', 'Browse tag posts', {
  actor: 'guest',
  query: { page: 1 },
  test: page + '\n' + contains('postId'),
});
request(blog, 'AuthorsController.getAuthor', 'Read public author page', {
  actor: 'guest',
  query: { postsPage: 1, itinerariesPage: 1 },
  test: check(
    'Author profile and public resources',
    `j.id === pm.variables.get('userId') && typeof j.name === 'string' && typeof j.joinedAt === 'string' && j.posts.items.some(p => p.id === pm.variables.get('postId')) && j.publicItineraries.items.some(i => i.id === pm.variables.get('itineraryId'))`,
  ),
});
request(
  blog,
  'PostImageFilesController.getImage',
  'Guest reads published post image',
  { actor: 'guest', binary: true },
);
request(blog, 'PostsController.addComment', 'Create comment', {
  body: { body: 'Postman comment' },
  test:
    capture('commentId', 'j.id') +
    '\n' +
    check(
      'Comment contract',
      `j.postId === pm.variables.get('postId') && j.body === 'Postman comment' && j.author.id === pm.variables.get('userId')`,
    ),
});
request(blog, 'CommentsController.update', 'Update comment', {
  body: { body: 'Updated comment' },
  test: check('Updated comment result', `j.body === 'Updated comment'`),
});
request(blog, 'PostsController.like', 'Like post once', {
  test: check(
    'Like created',
    `j.postId === pm.variables.get('postId') && j.liked === true && j.likeCount === 1`,
  ),
});
request(blog, 'PostsController.like', 'Duplicate like conflicts', {
  status: 409,
});
request(
  blog,
  'PostsController.findOne',
  'Verify persisted comment and like count',
  {
    test: check(
      'Comment and counters persisted',
      `j.comments.items.some(c => c.id === pm.variables.get('commentId') && c.body === 'Updated comment') && j.commentCount === 1 && j.likeCount === 1 && j.likedByMe === true`,
    ),
  },
);
request(blog, 'PostsController.unlike', 'Unlike post', {
  test: check('Like removed', `j.liked === false && j.likeCount === 0`),
});

const ownership = folder('04 Cross-user ownership and session replacement');
request(ownership, 'AuthController.register', 'Register a separate traveller', {
  body: { ...registration, email: 'other-{{testEmail}}' },
  test: check(
    'Different user registered',
    `j.user.id !== pm.variables.get('userId')`,
  ),
});
request(ownership, 'AuthController.login', 'Login separate traveller', {
  body: { email: 'other-{{testEmail}}', password: '{{testPassword}}' },
  test: loginTest('otherAccessToken'),
});
request(
  ownership,
  'ItinerariesController.findOne',
  'Other traveller cannot read owner-only itinerary route',
  { actor: 'other', status: 404 },
);
request(
  ownership,
  'ActivitiesController.update',
  'Other traveller cannot update activity',
  { actor: 'other', body: { name: 'Unauthorized update' }, status: 404 },
);
request(
  ownership,
  'BudgetEntriesController.update',
  'Other traveller cannot update budget',
  { actor: 'other', body: { amount: 1 }, status: 404 },
);
request(
  ownership,
  'TransportCostsController.update',
  'Other traveller cannot update transport',
  { actor: 'other', body: { amount: 1 }, status: 404 },
);
request(
  ownership,
  'PostsController.update',
  'Other traveller cannot edit post',
  { actor: 'other', body: { title: 'Unauthorized update' }, status: 404 },
);
request(
  ownership,
  'CommentsController.update',
  'Other traveller cannot edit comment',
  { actor: 'other', body: { body: 'Unauthorized update' }, status: 404 },
);
request(
  ownership,
  'AuthController.login',
  'New login replaces original traveller session',
  {
    body: login,
    pre: `pm.variables.set('revokedAccessToken', pm.variables.get('accessToken'));`,
    test: loginTest('accessToken'),
  },
);
request(
  ownership,
  'ItinerariesController.findMine',
  'Previous login cookie cannot revive replaced session',
  { actor: 'revoked', status: 401 },
);
request(ownership, 'PostsController.findMine', 'New session remains usable', {
  query: { page: 1 },
  test: page + '\n' + contains('postId'),
});

const negatives = folder(
  '05 Authentication authorization validation and missing resources',
);
const bodies = {
  'AuthController.register': registration,
  'AuthController.login': login,
  'ItinerariesController.create': trip,
  'ItinerariesController.update': { title: 'Valid update' },
  'ItineraryDaysController.addDay': day,
  'ItineraryDaysController.updateDay': { notes: 'Valid notes' },
  'ItineraryDaysController.reorderDay': { dayId: '{{dayId}}', newPosition: 1 },
  'ActivitiesController.create': activity,
  'ActivitiesController.update': { name: 'Valid activity' },
  'BudgetEntriesController.create': budget,
  'BudgetEntriesController.update': { amount: 75 },
  'TransportCostsController.create': transport,
  'TransportCostsController.update': { amount: 250 },
  'PostsController.create': post,
  'PostsController.update': { title: 'Valid post' },
  'PostsController.attachItinerary': { itineraryId: '{{itineraryId}}' },
  'PostsController.addComment': { body: 'Valid comment' },
  'CommentsController.update': { body: 'Valid comment' },
};
for (const r of routes.filter((r) => r.module !== 'Application')) {
  const handler = `${r.controller}.${r.handler}`;
  if (r.guarded) {
    request(negatives, handler, `401 ${r.key}`, {
      actor: 'guest',
      status: 401,
      body: bodies[handler],
    });
    request(negatives, handler, `403 ${r.key}`, {
      actor: 'role',
      status: 403,
      body: bodies[handler],
    });
  }
  if (r.params.some((p) => p.in === 'Body')) {
    const invalid =
      handler === 'ItinerariesController.update'
        ? { title: null }
        : { unexpectedField: true };
    request(negatives, handler, `400 body ${r.key}`, {
      body: invalid,
      status: 400,
    });
  }
  if (r.params.some((p) => p.in === 'Query')) {
    request(negatives, handler, `400 query ${r.key}`, {
      query: { unexpectedQuery: 'invalid' },
      status: 400,
    });
  }
  if (r.path.includes(':id') && r.errors.includes(404)) {
    request(negatives, handler, `404 ${r.key}`, {
      params: { id: '000000000000000000000000' },
      status: 404,
      body: bodies[handler],
      ...(r.params.some((p) => p.in === 'UploadedFile')
        ? { upload: true }
        : {}),
    });
    request(negatives, handler, `400 malformed id ${r.key}`, {
      params: { id: 'not-an-object-id' },
      status: 400,
      body: bodies[handler],
      ...(r.params.some((p) => p.in === 'UploadedFile')
        ? { upload: true }
        : {}),
    });
  }
  if (r.params.some((p) => p.in === 'UploadedFile'))
    request(negatives, handler, `400 missing upload ${r.key}`, { status: 400 });
}
request(
  negatives,
  'PublicItinerariesController.search',
  'Reject contradictory duration filters',
  { query: { minDays: 5, maxDays: 2 }, status: 400 },
);
request(
  negatives,
  'ActivitiesController.create',
  'Reject invalid activity time and negative cost',
  {
    body: { ...activity, time: '25:99', cost: { amount: -1, currency: 'EGP' } },
    status: 400,
  },
);
request(
  negatives,
  'BudgetEntriesController.create',
  'Reject negative budget amount',
  { body: { ...budget, amount: -1 }, status: 400 },
);
request(
  negatives,
  'TransportCostsController.create',
  'Reject same origin and destination',
  { body: { ...transport, toCityId: 'cairo' }, status: 400 },
);
request(
  negatives,
  'BudgetSummaryController.getSummary',
  'Reject unsupported summary currency',
  { query: { currency: 'ZZZ' }, status: 400 },
);

const cleanup = folder('06 Cleanup and persistence verification');
request(cleanup, 'CommentsController.remove', 'Delete created comment');
request(
  cleanup,
  'PostsController.findOne',
  'Verify comment deletion and counters',
  {
    test: check(
      'Comment removed from persisted post',
      `j.commentCount === 0 && j.likeCount === 0 && !j.comments.items.some(c => c.id === pm.variables.get('commentId'))`,
    ),
  },
);
request(cleanup, 'CommentsController.update', 'Deleted comment returns 404', {
  body: { body: 'Deleted' },
  status: 404,
});
request(cleanup, 'PostsController.removeImage', 'Remove post image', {
  test: check('No remaining post images', 'j.images.length === 0'),
});
request(
  cleanup,
  'PostImageFilesController.getImage',
  'Deleted post image returns 404',
  { status: 404 },
);
request(cleanup, 'PostsController.attachItinerary', 'Detach itinerary', {
  body: { itineraryId: null },
  test: check('Attachment removed', 'j.itinerary === null'),
});
request(cleanup, 'PostsController.remove', 'Delete created post');
request(cleanup, 'PostsController.findOne', 'Deleted post returns 404', {
  status: 404,
});
request(cleanup, 'ActivitiesController.removeImage', 'Remove activity image', {
  test: check('No remaining activity images', 'j.images.length === 0'),
});
request(
  cleanup,
  'ActivityImagesController.getImage',
  'Deleted activity image returns 404',
  { status: 404 },
);
request(cleanup, 'ActivitiesController.remove', 'Delete activity');
request(
  cleanup,
  'ActivitiesController.update',
  'Deleted activity returns 404',
  { body: { name: 'Deleted' }, status: 404 },
);
request(cleanup, 'BudgetEntriesController.remove', 'Delete budget');
request(
  cleanup,
  'BudgetEntriesController.update',
  'Deleted budget returns 404',
  { body: { amount: 1 }, status: 404 },
);
request(cleanup, 'TransportCostsController.remove', 'Delete transport cost');
request(
  cleanup,
  'TransportCostsController.update',
  'Deleted transport returns 404',
  { body: { amount: 1 }, status: 404 },
);
request(
  cleanup,
  'BudgetSummaryController.getSummary',
  'Verify all costs removed',
  {
    query: { currency: 'EGP' },
    test: check(
      'Zero total after child deletion',
      'j.total === 0 && j.byDay.every(d => d.total === 0)',
    ),
  },
);
request(cleanup, 'ItineraryDaysController.removeDay', 'Delete first day', {
  test: check(
    'Day removed and remaining day renumbered',
    `j.days.length === 1 && j.days[0].id === pm.variables.get('secondDayId') && j.days[0].dayNumber === 1 && !j.days.some(d => d.id === pm.variables.get('dayId'))`,
  ),
});
request(
  cleanup,
  'ItinerariesController.findOne',
  'Verify day deletion persisted',
  {
    test: check(
      'Deleted day absent',
      `j.days.length === 1 && !j.days.some(d => d.id === pm.variables.get('dayId'))`,
    ),
  },
);
request(
  cleanup,
  'ItineraryDaysController.updateDay',
  'Deleted day returns 404',
  { body: { notes: 'Deleted' }, status: 404 },
);
request(cleanup, 'ItinerariesController.remove', 'Delete original itinerary');
request(
  cleanup,
  'ItinerariesController.findOne',
  'Deleted original returns 404',
  { status: 404 },
);
request(
  cleanup,
  'ItinerariesController.findOne',
  'Clone survives original deletion with independent children',
  {
    params: { id: '{{cloneId}}' },
    test: check(
      'Clone independence persisted',
      `j.id === pm.variables.get('cloneId') && j.days.length === 2 && j.days.flatMap(d => d.activities).length === 1 && j.days.flatMap(d => d.budgetEntries).length === 1 && j.days.flatMap(d => d.transportCosts).length === 1`,
    ),
  },
);
request(cleanup, 'ItinerariesController.remove', 'Delete cloned itinerary', {
  params: { id: '{{cloneId}}' },
});
request(cleanup, 'ItinerariesController.findOne', 'Deleted clone returns 404', {
  params: { id: '{{cloneId}}' },
  status: 404,
});
request(
  cleanup,
  'AuthController.logout',
  'Logout traveller and invalidate session',
  {
    pre: `pm.variables.set('revokedAccessToken', pm.variables.get('accessToken'));`,
    test:
      check('Logout contract', `j.message === 'Logout successful'`) +
      `\npm.test('Logout clears both cookies', () => { const c = pm.response.headers.all().filter(h => h.key.toLowerCase() === 'set-cookie').map(h => h.value); pm.expect(c.some(v => v.startsWith('access_token=;'))).to.eql(true); pm.expect(c.some(v => v.startsWith('refresh_token=;'))).to.eql(true); });`,
  },
);
request(
  cleanup,
  'ItinerariesController.findMine',
  'Replayed logged-out cookie rejected by itinerary guard',
  { actor: 'revoked', status: 401 },
);
request(
  cleanup,
  'PostsController.findMine',
  'Replayed logged-out cookie rejected by blog guard',
  { actor: 'revoked', status: 401 },
);
request(cleanup, 'AuthController.logout', 'Logout is idempotent', {
  actor: 'guest',
  test: check('Idempotent logout', `j.message === 'Logout successful'`),
});
request(cleanup, 'AuthController.logout', 'Logout seeded role session', {
  actor: 'role',
  test: check('Role session logout', `j.message === 'Logout successful'`),
});
request(cleanup, 'AuthController.logout', 'Logout separate traveller', {
  actor: 'other',
  test: check('Other traveller logout', `j.message === 'Logout successful'`),
});

// Keep every scenario grouped under its actual module, including shared negative/cleanup phases.
for (const f of [negatives, cleanup]) {
  const items = f.item;
  f.item = ['Auth', 'Itineraries', 'Blog']
    .map((module) => ({
      name: module,
      item: items.filter(
        (i) =>
          routes.find(
            (r) => r.key === scenarios.find((s) => s.id === i.id).route,
          ).module === module,
      ),
    }))
    .filter((g) => g.item.length);
  // Cleanup has cross-module dependencies: retain authored execution order instead.
  if (f === cleanup) f.item = items;
}
const guard = `const base = pm.variables.get('baseUrl');
if (!new RegExp('^http://(localhost|127[.]0[.]0[.]1):[0-9]+$').test(base || '') || !pm.environment.get('sandboxKey')) {
  pm.execution.skipRequest(); throw new Error('Start npm run postman:serve and import its local sandbox environment first.');
}
if (pm.info.requestName !== 'Verify isolated test server' && pm.variables.get('sandboxVerified') !== pm.environment.get('sandboxKey')) {
  pm.execution.skipRequest(); throw new Error('Run the entire collection from the sandbox check; isolated database handshake is required.');
}`;
const collection = {
  info: {
    name: 'Travel Planning and Booking — develop API regression',
    schema:
      'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    description:
      'Generated from develop controllers and DTOs. Run all folders in order with one iteration against the disposable sandbox (npm run postman:serve), or use npm run postman:test. Cookies are captured from Set-Cookie in runtime variables and sent explicitly with the jar disabled to isolate actors. Never export runtime credentials or cookies.',
  },
  variable: [
    { key: 'baseUrl', value: 'http://localhost:3000', type: 'string' },
    ...variables.map((key) => ({ key, value: '', type: 'string' })),
  ],
  event: [script('prerequest', guard)],
  item: folders,
};
const environment = {
  name: 'Travel API — safe template (start sandbox first)',
  values: [
    { key: 'baseUrl', value: 'http://localhost:3000', enabled: true },
    ...['sandboxKey', 'roleEmail', 'rolePassword'].map((key) => ({
      key,
      value: '',
      type:
        key === 'rolePassword' || key === 'sandboxKey' ? 'secret' : 'default',
      enabled: true,
    })),
  ],
  _postman_variable_scope: 'environment',
};
// Record the API source snapshot, independent of commits to the testing tools.
const commit = execFileSync('git', ['rev-parse', 'develop'], {
  cwd: backend,
  encoding: 'utf8',
}).trim();
const manifest = { branch: 'develop', commit, routes, dtos, scenarios };
for (const [name, value] of Object.entries({
  'travel-api.postman_collection.json': collection,
  'sandbox.postman_environment.json': environment,
  'route-manifest.json': manifest,
}))
  fs.writeFileSync(
    path.join(output, name),
    JSON.stringify(value, null, 2) + '\n',
  );
fs.mkdirSync(path.join(output, 'fixtures'), { recursive: true });
fs.writeFileSync(
  path.join(output, 'fixtures/pixel.png'),
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
    'base64',
  ),
);
const md = [
  `# API inventory`,
  ``,
  `Source: develop at \`${commit}\`. ${routes.length} application HTTP routes. Swagger UI and JSON are infrastructure at \`/api/docs\` and \`/api/docs-json\`; implicit HEAD/OPTIONS and static Swagger assets are not application endpoints. UsersModule has models but no HTTP controller.`,
  '',
  'All path IDs are required 24-character MongoDB ObjectIds; fileName is a server-issued UUID plus .png/.jpg; tag is 1–30 characters. All query fields are optional. The global ValidationPipe rejects unknown fields and validates DTOs with transformation enabled. Money uses JSON numbers from 0 through 1,000,000,000, with at most two decimals; supported currency codes come from reference data. Errors below include source-derived validation/guard/service behavior, even when Swagger omits them.',
  '',
  'Protected routes require a signed access_token cookie with the current sid, active account, stored refresh hash and activity within 30 minutes; admins/moderators get 403. Ownership generally returns 404. Optional-cookie reads expose public content to guests and private content to its owner/admin. Login returns 201, logout 200. No token-refresh or user-management endpoint is registered.',
  '',
];
for (const module of ['Application', 'Auth', 'Itineraries', 'Blog']) {
  md.push(
    `## ${module}`,
    '',
    '| Method | Full path | Controller.method | Body / query / path | Authentication / authorization | Success | Errors |',
    '|---|---|---|---|---|---|---|',
  );
  for (const r of routes.filter((r) => r.module === module))
    md.push(
      `| ${r.method} | \`${r.path}\` | [${r.controller}.${r.handler}](../${r.file}) | ${r.params.map((p) => `${p.in}: ${p.in === 'UploadedFile' ? 'multipart field image (JPG/PNG, max 5 MiB)' : p.name || p.type}`).join('; ') || 'None'} | ${r.auth} | ${r.status} | ${r.errors.join(', ') || '—'} |`,
    );
  md.push('');
}
md.push(
  '## DTO fields and validation',
  '',
  'Required fields have no `?`. Inherited fields and PartialType behavior are stated below each DTO. PATCH fields may be omitted; explicit null is rejected except activity time/cost and attached itineraryId. See linked source for service-level cross-field and reference checks.',
  '',
);
for (const [name, dto] of Object.entries(dtos)) {
  md.push(
    `### ${name}`,
    '',
    `[Source](../${dto.file})${dto.extends ? '. ' + dto.extends : ''}`,
    '',
    '| Field | Type | Required | Validation / transformation |',
    '|---|---|---|---|',
  );
  for (const field of dto.fields)
    md.push(
      `| ${field.name} | ${field.type?.replaceAll('|', '\\|')} | ${field.optional ? 'No' : 'Yes'} | ${field.rules.replaceAll('|', '\\|').replaceAll(/\r?\n/g, ' ')} |`,
    );
  md.push('');
}
md.push(
  '## Relevant errors',
  '',
  '- 400: DTO/parameter validation, unknown reference country/city/currency, empty supported PATCH bodies, invalid day positions, invalid/missing upload, unpublished-post interactions or same-city transport.',
  '- 401: absent/invalid/revoked/replaced/expired access session, invalid login credentials or login lockout.',
  '- 403: suspended/deactivated account, non-user role on protected features, or editing a moderator-hidden comment.',
  '- 404: missing resource, concealed ownership/visibility failure, missing child/file or unlike without an existing like.',
  '- 409: duplicate email/like, optimistic concurrency, day limit, city outside itinerary countries, removing an in-use country or image limit.',
  '- 413: upload exceeds 5 MiB. 503: currency conversion needs rates and neither live nor cached rates are available.',
  '',
  'Swagger completeness and actual execution coverage are reported in [COVERAGE.md](COVERAGE.md).',
);
fs.writeFileSync(path.join(output, 'API-INVENTORY.md'), md.join('\n') + '\n');
const missing = routes.filter(
  (r) => !scenarios.some((s) => s.route === r.key && s.expectedStatus < 400),
);
if (missing.length)
  throw new Error(
    `Routes lack success scenarios: ${missing.map((r) => r.key)}`,
  );
console.log(
  `Generated ${routes.length} routes, ${scenarios.length} scenarios, ${Object.keys(dtos).length} DTOs at ${commit}.`,
);
