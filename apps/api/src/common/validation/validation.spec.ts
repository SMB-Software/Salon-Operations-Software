import { IsEmail, IsString, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { createValidationPipe, ValidationFailedException } from './validation.js';

class AddressDto {
  @IsString()
  city!: string;
}

class CreateThingDto {
  @IsEmail()
  email!: string;

  @ValidateNested()
  @Type(() => AddressDto)
  address!: AddressDto;
}

describe('createValidationPipe', () => {
  const pipe = createValidationPipe();
  const meta = { type: 'body' as const, metatype: CreateThingDto };

  it('returns field-level details, including nested paths', async () => {
    const error = await pipe
      .transform({ email: 'nope', address: { city: 7 } }, meta)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ValidationFailedException);
    const { details } = error as ValidationFailedException;
    expect(Object.keys(details).sort()).toEqual(['address.city', 'email']);
  });

  it('rejects unknown properties such as a smuggled tenantId', async () => {
    const error = await pipe
      .transform({ email: 'a@b.co', address: { city: 'Kandy' }, tenantId: 'x' }, meta)
      .catch((e: unknown) => e);
    expect((error as ValidationFailedException).details).toHaveProperty('tenantId');
  });

  it('passes valid input', async () => {
    const value = await pipe.transform({ email: 'a@b.co', address: { city: 'Galle' } }, meta);
    expect(value).toBeInstanceOf(CreateThingDto);
  });
});
