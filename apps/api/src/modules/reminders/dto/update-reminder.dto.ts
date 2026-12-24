import {
  REMINDER_REPEAT_MAX_KM,
  REMINDER_REPEAT_MAX_MONTHS,
  ReminderType,
} from '@vehicle-vault/shared';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class UpdateReminderDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  title?: string;

  @IsOptional()
  @IsEnum(ReminderType)
  type?: ReminderType;

  /** Null takes the date away; the reminder must keep a date or an odometer. */
  @IsOptional()
  @IsDateString()
  dueDate?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 0 })
  @Min(0)
  dueOdometer?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string | null;

  /** Null stops it repeating on that dimension. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(REMINDER_REPEAT_MAX_MONTHS)
  repeatEveryMonths?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(REMINDER_REPEAT_MAX_KM)
  repeatEveryKm?: number | null;

  /** Marks it done, as of when it was: a phone may say so days later. */
  @IsOptional()
  @IsDateString()
  completedAt?: string;
}
