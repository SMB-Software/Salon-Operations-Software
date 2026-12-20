import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { LoyaltyAccount, LoyaltyProgram, LoyaltyTransaction } from '@salon/shared';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  NotEquals,
} from 'class-validator';
import { IsPositiveMoney } from '../../../common/validation/money.validators.js';
import { trim } from '../../../common/validation/transforms.js';

export class UpdateLoyaltyProgramDto {
  /** Turning it on also adds a "Loyalty points" payment method at the till; off hides it. */
  @IsBoolean()
  isEnabled: boolean;

  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name: string;

  /** Money spent (after discounts, before tax) for one point. */
  @ApiProperty({ example: '100.00' })
  @IsPositiveMoney()
  spendPerPoint: string;

  /** What one point pays. */
  @ApiProperty({ example: '1.00' })
  @IsPositiveMoney()
  pointValue: string;

  /** Fewest points a client must hold before paying with points. */
  @ApiProperty({ minimum: 0, maximum: 1000000, example: 100 })
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  minRedeemPoints: number;
}

export class AdjustPointsDto {
  /** Points to add (positive) or take away (negative). */
  @ApiProperty({ example: 50 })
  @IsInt()
  @NotEquals(0)
  @Min(-1_000_000)
  @Max(1_000_000)
  points: number;

  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(255)
  reason: string;
}

export class LoyaltyAccountQuery {
  /** How many of the latest entries to return. */
  @ApiPropertyOptional({ minimum: 1, maximum: 200, default: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit: number = 50;
}

export class LoyaltyProgramResponseDto implements LoyaltyProgram {
  isEnabled: boolean;
  name: string;
  spendPerPoint: string;
  pointValue: string;
  minRedeemPoints: number;
  updatedAt: string | null;
}

export class LoyaltyAccountResponseDto implements LoyaltyAccount {
  customerId: string;
  balance: number;
  balanceValue: string;
  earned: number;
  redeemed: number;
  @ApiProperty({ type: [Object], description: 'Newest first.' })
  transactions: LoyaltyTransaction[];
}
