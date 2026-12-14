import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateProfileDto } from './update-profile.dto';

describe('UpdateProfileDto (ACC-09)', () => {
  const check = async (body: object) => {
    const dto = plainToInstance(UpdateProfileDto, body);
    const errors = await validate(dto);
    return { dto, fields: errors.map((error) => error.property) };
  };

  it.each(['+20 100 123 4567', '01001234567', '(02) 2736-5000'])(
    'accepts the phone number %s',
    async (phone) => {
      expect((await check({ phone })).fields).toEqual([]);
    },
  );

  it.each(['abc', '123', '+20 100 abc 4567', '1'.repeat(16), '20+1001234567'])(
    'rejects the phone number %s',
    async (phone) => {
      expect((await check({ phone })).fields).toEqual(['phone']);
    },
  );

  it('clears the phone number when it is empty or null', async () => {
    for (const phone of ['', '   ', null]) {
      const { dto, fields } = await check({ phone });
      expect(fields).toEqual([]);
      expect(dto.phone).toBeNull();
    }
  });

  it('rejects a blank or overlong name', async () => {
    expect((await check({ name: '  ' })).fields).toEqual(['name']);
    expect((await check({ name: 'a'.repeat(101) })).fields).toEqual(['name']);
  });
});
