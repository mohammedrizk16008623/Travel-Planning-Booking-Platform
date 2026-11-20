import { BadRequestException } from '@nestjs/common';

export const LIST_PAGE_SIZE = 10;

export function parseListPage(value = '1', limit = String(LIST_PAGE_SIZE)) {
  const page = Number(value);
  if (
    typeof value !== 'string' ||
    !/^\d+$/.test(value) ||
    !Number.isSafeInteger(page) ||
    page < 1 ||
    page > 1_000_000 ||
    limit !== String(LIST_PAGE_SIZE)
  ) {
    throw new BadRequestException(
      `Invalid pagination. Page size is ${LIST_PAGE_SIZE}.`,
    );
  }
  return page;
}

export function paginateList<T>(rows: T[], page: number) {
  return {
    items: rows.slice((page - 1) * LIST_PAGE_SIZE, page * LIST_PAGE_SIZE),
    meta: {
      page,
      pageSize: LIST_PAGE_SIZE,
      totalItems: rows.length,
      totalPages: Math.ceil(rows.length / LIST_PAGE_SIZE),
    },
  };
}
