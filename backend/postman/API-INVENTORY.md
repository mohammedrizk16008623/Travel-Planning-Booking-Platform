# API inventory

Source: develop at `253a58bd48fba2944f44f713061b486e42b0570e`. 46 application HTTP routes. Swagger UI and JSON are infrastructure at `/api/docs` and `/api/docs-json`; implicit HEAD/OPTIONS and static Swagger assets are not application endpoints. UsersModule has models but no HTTP controller.

All path IDs are required 24-character MongoDB ObjectIds; fileName is a server-issued UUID plus .png/.jpg; tag is 1–30 characters. All query fields are optional. The global ValidationPipe rejects unknown fields and validates DTOs with transformation enabled. Money uses JSON numbers from 0 through 1,000,000,000, with at most two decimals; supported currency codes come from reference data. Errors below include source-derived validation/guard/service behavior, even when Swagger omits them.

Protected routes require a signed access_token cookie with the current sid, active account, stored refresh hash and activity within 30 minutes; admins/moderators get 403. Ownership generally returns 404. Optional-cookie reads expose public content to guests and private content to its owner/admin. Login returns 201, logout 200. No token-refresh or user-management endpoint is registered.

## Application

| Method | Full path | Controller.method | Body / query / path | Authentication / authorization | Success | Errors |
|---|---|---|---|---|---|---|
| GET | `/` | [AppController.getHello](../src/app.controller.ts) | None | Public | 200 | — |

## Auth

| Method | Full path | Controller.method | Body / query / path | Authentication / authorization | Success | Errors |
|---|---|---|---|---|---|---|
| POST | `/api/auth/register` | [AuthController.register](../src/auth/auth.controller.ts) | Body: RegisterDto | Public | 201 | 400, 409 |
| POST | `/api/auth/login` | [AuthController.login](../src/auth/auth.controller.ts) | Body: LoginDto | Public | 201 | 400, 401, 403 |
| POST | `/api/auth/logout` | [AuthController.logout](../src/auth/auth.controller.ts) | None | Public | 200 | — |

## Itineraries

| Method | Full path | Controller.method | Body / query / path | Authentication / authorization | Success | Errors |
|---|---|---|---|---|---|---|
| POST | `/api/itineraries/:id/days/:dayId/activities` | [ActivitiesController.create](../src/itineraries/activities.controller.ts) | Param: id; Param: dayId; Body: CreateActivityDto | access_token cookie; active session; role=user; resource owner | 201 | 400, 401, 403, 404 |
| PATCH | `/api/activities/:id` | [ActivitiesController.update](../src/itineraries/activities.controller.ts) | Param: id; Body: UpdateActivityDto | access_token cookie; active session; role=user; resource owner | 200 | 400, 401, 403, 404, 409 |
| DELETE | `/api/activities/:id` | [ActivitiesController.remove](../src/itineraries/activities.controller.ts) | Param: id | access_token cookie; active session; role=user; resource owner | 204 | 400, 401, 403, 404 |
| POST | `/api/activities/:id/images` | [ActivitiesController.addImage](../src/itineraries/activities.controller.ts) | Param: id; UploadedFile: multipart field image (JPG/PNG, max 5 MiB) | access_token cookie; active session; role=user; resource owner | 201 | 400, 401, 403, 404, 409, 413 |
| DELETE | `/api/activities/:id/images/:imageId` | [ActivitiesController.removeImage](../src/itineraries/activities.controller.ts) | Param: id; Param: imageId | access_token cookie; active session; role=user; resource owner | 200 | 400, 401, 403, 404 |
| GET | `/api/activity-images/:fileName` | [ActivityImagesController.getImage](../src/itineraries/activity-images.controller.ts) | Param: fileName | Optional cookie: public content or owner/admin; inaccessible content returns 404 | 200 | 404 |
| POST | `/api/itineraries/:id/days/:dayId/budgets` | [BudgetEntriesController.create](../src/itineraries/budget-entries.controller.ts) | Param: id; Param: dayId; Body: CreateBudgetEntryDto | access_token cookie; active session; role=user; resource owner | 201 | 400, 401, 403, 404 |
| PATCH | `/api/budgets/:id` | [BudgetEntriesController.update](../src/itineraries/budget-entries.controller.ts) | Param: id; Body: UpdateBudgetEntryDto | access_token cookie; active session; role=user; resource owner | 200 | 400, 401, 403, 404, 409 |
| DELETE | `/api/budgets/:id` | [BudgetEntriesController.remove](../src/itineraries/budget-entries.controller.ts) | Param: id | access_token cookie; active session; role=user; resource owner | 204 | 400, 401, 403, 404 |
| GET | `/api/itineraries/:id/budget-summary` | [BudgetSummaryController.getSummary](../src/itineraries/budget-summary.controller.ts) | Param: id; Query: BudgetSummaryQueryDto | access_token cookie; active session; role=user; resource owner | 200 | 400, 401, 403, 404, 503 |
| POST | `/api/itineraries` | [ItinerariesController.create](../src/itineraries/itineraries.controller.ts) | Body: CreateItineraryDto | access_token cookie; active session; role=user | 201 | 400, 401, 403 |
| GET | `/api/itineraries` | [ItinerariesController.findMine](../src/itineraries/itineraries.controller.ts) | Query: ListItinerariesQueryDto | access_token cookie; active session; role=user | 200 | 400, 401, 403 |
| GET | `/api/itineraries/:id` | [ItinerariesController.findOne](../src/itineraries/itineraries.controller.ts) | Param: id | access_token cookie; active session; role=user; resource owner | 200 | 400, 401, 403, 404 |
| PATCH | `/api/itineraries/:id` | [ItinerariesController.update](../src/itineraries/itineraries.controller.ts) | Param: id; Body: UpdateItineraryDto | access_token cookie; active session; role=user; resource owner | 200 | 400, 401, 403, 404, 409 |
| DELETE | `/api/itineraries/:id` | [ItinerariesController.remove](../src/itineraries/itineraries.controller.ts) | Param: id | access_token cookie; active session; role=user; resource owner | 204 | 400, 401, 403, 404 |
| POST | `/api/itineraries/:id/days` | [ItineraryDaysController.addDay](../src/itineraries/itinerary-days.controller.ts) | Param: id; Body: AddDayDto | access_token cookie; active session; role=user; resource owner | 201 | 400, 401, 403, 404, 409 |
| PATCH | `/api/itineraries/:id/days/reorder` | [ItineraryDaysController.reorderDay](../src/itineraries/itinerary-days.controller.ts) | Param: id; Body: ReorderDayDto | access_token cookie; active session; role=user; resource owner | 200 | 400, 401, 403, 404, 409 |
| PATCH | `/api/itineraries/:id/days/:dayId` | [ItineraryDaysController.updateDay](../src/itineraries/itinerary-days.controller.ts) | Param: id; Param: dayId; Body: UpdateDayDto | access_token cookie; active session; role=user; resource owner | 200 | 400, 401, 403, 404, 409 |
| DELETE | `/api/itineraries/:id/days/:dayId` | [ItineraryDaysController.removeDay](../src/itineraries/itinerary-days.controller.ts) | Param: id; Param: dayId | access_token cookie; active session; role=user; resource owner | 200 | 400, 401, 403, 404, 409 |
| GET | `/api/itineraries/public/search` | [PublicItinerariesController.search](../src/itineraries/public-itineraries.controller.ts) | Query: PublicSearchQueryDto | Public | 200 | 400 |
| GET | `/api/itineraries/public/:id` | [PublicItinerariesController.findPublic](../src/itineraries/public-itineraries.controller.ts) | Param: id | Public | 200 | 400, 404 |
| POST | `/api/itineraries/:id/clone` | [PublicItinerariesController.clone](../src/itineraries/public-itineraries.controller.ts) | Param: id | access_token cookie; active session; role=user; source public and non-hidden (ownership not required) | 201 | 400, 401, 403, 404 |
| POST | `/api/itineraries/:id/transport-costs` | [TransportCostsController.create](../src/itineraries/transport-costs.controller.ts) | Param: id; Body: CreateTransportCostDto | access_token cookie; active session; role=user; resource owner | 201 | 400, 401, 403, 404 |
| PATCH | `/api/transport-costs/:id` | [TransportCostsController.update](../src/itineraries/transport-costs.controller.ts) | Param: id; Body: UpdateTransportCostDto | access_token cookie; active session; role=user; resource owner | 200 | 400, 401, 403, 404, 409 |
| DELETE | `/api/transport-costs/:id` | [TransportCostsController.remove](../src/itineraries/transport-costs.controller.ts) | Param: id | access_token cookie; active session; role=user; resource owner | 204 | 400, 401, 403, 404 |

## Blog

| Method | Full path | Controller.method | Body / query / path | Authentication / authorization | Success | Errors |
|---|---|---|---|---|---|---|
| PATCH | `/api/comments/:id` | [CommentsController.update](../src/blog/blog-routes.controller.ts) | Param: id; Body: CommentDto | access_token cookie; active session; role=user; resource owner | 200 | 400, 401, 403, 404 |
| DELETE | `/api/comments/:id` | [CommentsController.remove](../src/blog/blog-routes.controller.ts) | Param: id | access_token cookie; active session; role=user; resource owner | 204 | 400, 401, 403, 404 |
| GET | `/api/tags/:tag/posts` | [TagsController.listByTag](../src/blog/blog-routes.controller.ts) | Param: tag; Query: PageQueryDto | Public | 200 | 400 |
| GET | `/api/authors/:id` | [AuthorsController.getAuthor](../src/blog/blog-routes.controller.ts) | Param: id; Query: AuthorQueryDto | Public | 200 | 400, 404 |
| GET | `/api/post-images/:fileName` | [PostImageFilesController.getImage](../src/blog/blog-routes.controller.ts) | Param: fileName | Optional cookie: public content or owner/admin; inaccessible content returns 404 | 200 | 404 |
| POST | `/api/posts` | [PostsController.create](../src/blog/posts.controller.ts) | Body: CreatePostDto | access_token cookie; active session; role=user | 201 | 400, 401, 403 |
| GET | `/api/posts` | [PostsController.list](../src/blog/posts.controller.ts) | Query: ListPostsQueryDto | Public | 200 | 400 |
| GET | `/api/posts/mine` | [PostsController.findMine](../src/blog/posts.controller.ts) | Query: MyPostsQueryDto | access_token cookie; active session; role=user | 200 | 400, 401, 403 |
| GET | `/api/posts/:id` | [PostsController.findOne](../src/blog/posts.controller.ts) | Param: id; Query: PostDetailQueryDto | Optional cookie: public content or owner/admin; inaccessible content returns 404 | 200 | 400, 404 |
| PATCH | `/api/posts/:id` | [PostsController.update](../src/blog/posts.controller.ts) | Param: id; Body: UpdatePostDto | access_token cookie; active session; role=user; resource owner | 200 | 400, 401, 403, 404, 409 |
| DELETE | `/api/posts/:id` | [PostsController.remove](../src/blog/posts.controller.ts) | Param: id | access_token cookie; active session; role=user; resource owner | 204 | 400, 401, 403, 404 |
| POST | `/api/posts/:id/comments` | [PostsController.addComment](../src/blog/posts.controller.ts) | Param: id; Body: CommentDto | access_token cookie; active session; role=user; published, viewable post (ownership not required) | 201 | 400, 401, 403, 404 |
| POST | `/api/posts/:id/like` | [PostsController.like](../src/blog/posts.controller.ts) | Param: id | access_token cookie; active session; role=user; published, viewable post (ownership not required) | 201 | 400, 401, 403, 404, 409 |
| DELETE | `/api/posts/:id/like` | [PostsController.unlike](../src/blog/posts.controller.ts) | Param: id | access_token cookie; active session; role=user; published, viewable post (ownership not required) | 200 | 400, 401, 403, 404 |
| POST | `/api/posts/:id/images` | [PostsController.addImage](../src/blog/posts.controller.ts) | Param: id; UploadedFile: multipart field image (JPG/PNG, max 5 MiB) | access_token cookie; active session; role=user; resource owner | 201 | 400, 401, 403, 404, 409, 413 |
| DELETE | `/api/posts/:id/images/:imageId` | [PostsController.removeImage](../src/blog/posts.controller.ts) | Param: id; Param: imageId | access_token cookie; active session; role=user; resource owner | 200 | 400, 401, 403, 404 |
| PATCH | `/api/posts/:id/itinerary` | [PostsController.attachItinerary](../src/blog/posts.controller.ts) | Param: id; Body: AttachItineraryDto | access_token cookie; active session; role=user; resource owner; attached itinerary also owned | 200 | 400, 401, 403, 404 |

## DTO fields and validation

Required fields have no `?`. Inherited fields and PartialType behavior are stated below each DTO. PATCH fields may be omitted; explicit null is rejected except activity time/cost and attached itineraryId. See linked source for service-level cross-field and reference checks.

### LoginDto

[Source](../src/auth/dto/login.dto.ts)

| Field | Type | Required | Validation / transformation |
|---|---|---|---|
| email | string | Yes | IsEmail() |
| password | string | Yes | IsString(); IsNotEmpty() |

### RegisterDto

[Source](../src/auth/dto/register.dto.ts)

| Field | Type | Required | Validation / transformation |
|---|---|---|---|
| name | string | Yes | IsString(); IsNotEmpty() |
| email | string | Yes | IsEmail(); IsNotEmpty() |
| password | string | Yes | IsString(); MinLength(8); Matches(/^(?=.*[A-Za-z])(?=.*\d).+$/, {     message: 'Password must contain at least one letter and one number',   }) |
| termsAccepted | boolean | Yes | IsBoolean(); Equals(true, { message: 'You must accept the terms and conditions' }) |
| privacyAccepted | boolean | Yes | IsBoolean(); Equals(true, { message: 'You must accept the privacy policy' }) |

### CommentDto

[Source](../src/blog/dto/comment.dto.ts)

| Field | Type | Required | Validation / transformation |
|---|---|---|---|
| body | string | Yes | Transform(trimString); IsString(); IsNotEmpty({ message: 'A comment cannot be empty' }); MaxLength(MAX_COMMENT_LENGTH, {     message: `A comment can be at most ${MAX_COMMENT_LENGTH} characters`,   }) |

### CreatePostDto

[Source](../src/blog/dto/post.dto.ts)

| Field | Type | Required | Validation / transformation |
|---|---|---|---|
| title | string | Yes | Transform(trimString); IsString(); IsNotEmpty({ message: 'title is required' }); MaxLength(MAX_TITLE_LENGTH) |
| body | string | Yes | Transform(trimString); IsString(); IsNotEmpty({ message: 'body is required' }); MaxLength(MAX_BODY_LENGTH) |
| tags | string[] | No | OptionalButNotNull(); Transform(normalizeTags); IsArray(); ArrayMaxSize(MAX_POST_TAGS, {     message: `A post can have at most ${MAX_POST_TAGS} tags`,   }); IsString({ each: true }); IsNotEmpty({ each: true, message: 'Tags cannot be empty' }); MaxLength(MAX_TAG_LENGTH, {     each: true,     message: `Each tag can be at most ${MAX_TAG_LENGTH} characters`,   }) |
| status | PostStatus | No | OptionalButNotNull(); IsEnum(PostStatus) |

### UpdatePostDto

[Source](../src/blog/dto/post.dto.ts)

| Field | Type | Required | Validation / transformation |
|---|---|---|---|
| title | string | No | OptionalButNotNull(); Transform(trimString); IsString(); IsNotEmpty({ message: 'title cannot be empty' }); MaxLength(MAX_TITLE_LENGTH) |
| body | string | No | OptionalButNotNull(); Transform(trimString); IsString(); IsNotEmpty({ message: 'body cannot be empty' }); MaxLength(MAX_BODY_LENGTH) |
| tags | string[] | No | OptionalButNotNull(); Transform(normalizeTags); IsArray(); ArrayMaxSize(MAX_POST_TAGS, {     message: `A post can have at most ${MAX_POST_TAGS} tags`,   }); IsString({ each: true }); IsNotEmpty({ each: true, message: 'Tags cannot be empty' }); MaxLength(MAX_TAG_LENGTH, {     each: true,     message: `Each tag can be at most ${MAX_TAG_LENGTH} characters`,   }) |
| status | PostStatus | No | OptionalButNotNull(); IsEnum(PostStatus) |

### AttachItineraryDto

[Source](../src/blog/dto/post.dto.ts)

| Field | Type | Required | Validation / transformation |
|---|---|---|---|
| itineraryId | string \| null | Yes | IsDefined({ message: 'itineraryId is required (use null to detach)' }); ValidateIf((_object: object, value: unknown) => value !== null); IsMongoId({ message: 'itineraryId must be a valid id' }) |

### PageQueryDto

[Source](../src/blog/dto/query.dto.ts)

| Field | Type | Required | Validation / transformation |
|---|---|---|---|
| page | number | No | OptionalButNotNull(); Type(() => Number); IsInt(); Min(1); Max(MAX_PAGE) |

### ListPostsQueryDto

[Source](../src/blog/dto/query.dto.ts). extends PageQueryDto

| Field | Type | Required | Validation / transformation |
|---|---|---|---|
| q | string | No | OptionalButNotNull(); Transform(trimString); IsString(); IsNotEmpty(); MaxLength(100) |
| tag | string | No | OptionalButNotNull(); Transform(({ value }: { value: unknown }) =>     typeof value === 'string' ? normalizeTag(value) : value); IsString(); IsNotEmpty(); MaxLength(MAX_TAG_LENGTH) |
| sort | PostSort | No | OptionalButNotNull(); IsEnum(PostSort) |

### MyPostsQueryDto

[Source](../src/blog/dto/query.dto.ts). extends PageQueryDto

| Field | Type | Required | Validation / transformation |
|---|---|---|---|
| status | PostStatus | No | OptionalButNotNull(); IsEnum(PostStatus) |

### PostDetailQueryDto

[Source](../src/blog/dto/query.dto.ts)

| Field | Type | Required | Validation / transformation |
|---|---|---|---|
| commentsPage | number | No | OptionalButNotNull(); Type(() => Number); IsInt(); Min(1); Max(MAX_PAGE) |

### AuthorQueryDto

[Source](../src/blog/dto/query.dto.ts)

| Field | Type | Required | Validation / transformation |
|---|---|---|---|
| postsPage | number | No | OptionalButNotNull(); Type(() => Number); IsInt(); Min(1); Max(MAX_PAGE) |
| itinerariesPage | number | No | OptionalButNotNull(); Type(() => Number); IsInt(); Min(1); Max(MAX_PAGE) |

### ActivityCostDto

[Source](../src/itineraries/dto/activity.dto.ts)

| Field | Type | Required | Validation / transformation |
|---|---|---|---|
| amount | number | Yes | IsMoneyAmount() |
| currency | string | Yes | IsCurrencyCode() |

### CreateActivityDto

[Source](../src/itineraries/dto/activity.dto.ts)

| Field | Type | Required | Validation / transformation |
|---|---|---|---|
| name | string | Yes | Transform(trim); IsString(); IsNotEmpty(); MaxLength(100) |
| description | string | No | OptionalButNotNull(); Transform(trim); IsString(); MaxLength(2000) |
| time | string | No | OptionalButNotNull(); Matches(TIME_PATTERN, { message: 'time must be HH:mm (24-hour)' }) |
| cost | ActivityCostDto | No | OptionalButNotNull(); IsObject({ message: 'cost must be an object' }); ValidateNested(); Type(() => ActivityCostDto) |

### UpdateActivityDto

[Source](../src/itineraries/dto/activity.dto.ts)

| Field | Type | Required | Validation / transformation |
|---|---|---|---|
| name | string | No | OptionalButNotNull(); Transform(trim); IsString(); IsNotEmpty(); MaxLength(100) |
| description | string | No | OptionalButNotNull(); Transform(trim); IsString(); MaxLength(2000) |
| time | string \| null | No | ClearableWithNull(); Matches(TIME_PATTERN, { message: 'time must be HH:mm (24-hour)' }) |
| cost | ActivityCostDto \| null | No | ClearableWithNull(); IsObject({ message: 'cost must be an object' }); ValidateNested(); Type(() => ActivityCostDto) |

### BudgetSummaryQueryDto

[Source](../src/itineraries/dto/budget-summary-query.dto.ts)

| Field | Type | Required | Validation / transformation |
|---|---|---|---|
| currency | string | No | OptionalButNotNull(); IsCurrencyCode() |

### CreateBudgetEntryDto

[Source](../src/itineraries/dto/budget.dto.ts)

| Field | Type | Required | Validation / transformation |
|---|---|---|---|
| category | BudgetCategory | Yes | IsEnum(BudgetCategory) |
| amount | number | Yes | IsMoneyAmount() |
| currency | string | Yes | IsCurrencyCode() |
| note | string | No | OptionalButNotNull(); Transform(trim); IsString(); MaxLength(200) |

### UpdateBudgetEntryDto

[Source](../src/itineraries/dto/budget.dto.ts). extends PartialType(CreateBudgetEntryDto, {
  skipNullProperties: false,
})

| Field | Type | Required | Validation / transformation |
|---|---|---|---|

### CreateTransportCostDto

[Source](../src/itineraries/dto/budget.dto.ts)

| Field | Type | Required | Validation / transformation |
|---|---|---|---|
| mode | TransportMode | Yes | IsEnum(TransportMode) |
| fromCityId | string | Yes | Transform(trimLower); IsString(); IsNotEmpty(); MaxLength(100) |
| toCityId | string | Yes | Transform(trimLower); IsString(); IsNotEmpty(); MaxLength(100) |
| amount | number | Yes | IsMoneyAmount() |
| currency | string | Yes | IsCurrencyCode() |
| dayId | string | Yes | IsMongoId() |
| note | string | No | OptionalButNotNull(); Transform(trim); IsString(); MaxLength(200) |

### UpdateTransportCostDto

[Source](../src/itineraries/dto/budget.dto.ts). extends PartialType(
  CreateTransportCostDto,
  { skipNullProperties: false },
)

| Field | Type | Required | Validation / transformation |
|---|---|---|---|

### CreateItineraryDto

[Source](../src/itineraries/dto/create-itinerary.dto.ts)

| Field | Type | Required | Validation / transformation |
|---|---|---|---|
| title | string | Yes | Transform(trim); IsString(); IsNotEmpty(); MaxLength(100) |
| countries | string[] | Yes | Transform(toUpperCodes); IsArray(); ArrayMinSize(1, { message: 'Select at least one country' }); ArrayMaxSize(50); ArrayUnique({ message: 'Countries must not repeat' }); IsString({ each: true }); Length(2, 2, { each: true, message: 'Each country must be a 2-letter code' }) |
| startDate | string | Yes | Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'startDate must be YYYY-MM-DD' }); IsDateString({ strict: true }) |

### AddDayDto

[Source](../src/itineraries/dto/day.dto.ts)

| Field | Type | Required | Validation / transformation |
|---|---|---|---|
| cityId | string | Yes | Transform(trimLower); IsString(); IsNotEmpty(); MaxLength(100) |
| notes | string | No | OptionalButNotNull(); Transform(trim); IsString(); MaxLength(MAX_DAY_NOTES_LENGTH) |
| position | number | No | OptionalButNotNull(); IsInt(); Min(1) |

### UpdateDayDto

[Source](../src/itineraries/dto/day.dto.ts)

| Field | Type | Required | Validation / transformation |
|---|---|---|---|
| cityId | string | No | OptionalButNotNull(); Transform(trimLower); IsString(); IsNotEmpty(); MaxLength(100) |
| notes | string | No | OptionalButNotNull(); Transform(trim); IsString(); MaxLength(MAX_DAY_NOTES_LENGTH) |

### ReorderDayDto

[Source](../src/itineraries/dto/day.dto.ts)

| Field | Type | Required | Validation / transformation |
|---|---|---|---|
| dayId | string | Yes | IsMongoId() |
| newPosition | number | Yes | IsInt(); Min(1) |

### ListItinerariesQueryDto

[Source](../src/itineraries/dto/list-itineraries-query.dto.ts)

| Field | Type | Required | Validation / transformation |
|---|---|---|---|
| page | number | No | OptionalButNotNull(); Type(() => Number); IsInt(); Min(1) |
| visibility | ItineraryVisibility | No | OptionalButNotNull(); IsEnum(ItineraryVisibility) |

### PublicSearchQueryDto

[Source](../src/itineraries/dto/public-search-query.dto.ts)

| Field | Type | Required | Validation / transformation |
|---|---|---|---|
| q | string | No | OptionalButNotNull(); Transform(trim); IsString(); IsNotEmpty(); MaxLength(100) |
| country | string | No | OptionalButNotNull(); Transform(({ value }: { value: unknown }) =>     typeof value === 'string' ? value.trim().toUpperCase() : value); IsString(); Length(2, 2) |
| city | string | No | OptionalButNotNull(); Transform(({ value }: { value: unknown }) =>     typeof value === 'string' ? value.trim().toLowerCase() : value); IsString(); IsNotEmpty(); MaxLength(100) |
| minDays | number | No | OptionalButNotNull(); Type(() => Number); IsInt(); Min(0); Max(MAX_ITINERARY_DAYS) |
| maxDays | number | No | OptionalButNotNull(); Type(() => Number); IsInt(); Min(0); Max(MAX_ITINERARY_DAYS) |
| page | number | No | OptionalButNotNull(); Type(() => Number); IsInt(); Min(1) |

### UpdateItineraryDto

[Source](../src/itineraries/dto/update-itinerary.dto.ts). extends PartialType(CreateItineraryDto, {
  skipNullProperties: false,
})

| Field | Type | Required | Validation / transformation |
|---|---|---|---|
| visibility | ItineraryVisibility | No | OptionalButNotNull(); IsEnum(ItineraryVisibility) |

## Relevant errors

- 400: DTO/parameter validation, unknown reference country/city/currency, empty supported PATCH bodies, invalid day positions, invalid/missing upload, unpublished-post interactions or same-city transport.
- 401: absent/invalid/revoked/replaced/expired access session, invalid login credentials or login lockout.
- 403: suspended/deactivated account, non-user role on protected features, or editing a moderator-hidden comment.
- 404: missing resource, concealed ownership/visibility failure, missing child/file or unlike without an existing like.
- 409: duplicate email/like, optimistic concurrency, day limit, city outside itinerary countries, removing an in-use country or image limit.
- 413: upload exceeds 5 MiB. 503: currency conversion needs rates and neither live nor cached rates are available.

Swagger completeness and actual execution coverage are reported in [COVERAGE.md](COVERAGE.md).
