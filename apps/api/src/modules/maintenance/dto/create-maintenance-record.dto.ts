import {
  MaintenanceCategory,
  MaintenanceLineItemKind,
  MaintenanceRecordStatus,
  MaintenanceSource,
} from '@vehicle-vault/shared';
import { Type } from 'class-transformer';
import { Transform } from 'class-transformer';
import {
  IsArray,
  IsDateString,
  IsEnum,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

import { roundMoney } from '../../../common/transforms/round-money.transform';

export class CreateMaintenanceLineItemDto {
  @IsEnum(MaintenanceLineItemKind)
  kind!: MaintenanceLineItemKind;

  @IsString()
  @MaxLength(160)
  name!: string;

  @IsOptional()
  @IsEnum(MaintenanceCategory)
  normalizedCategory?: MaintenanceCategory;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  quantity?: number;

  @IsOptional()
  @IsString()
  @MaxLength(24)
  unit?: string;

  @IsOptional()
  @Transform(({ value }) => roundMoney(value))
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  unitPrice?: number;

  @IsOptional()
  @Transform(({ value }) => roundMoney(value))
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  lineTotal?: number;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  brand?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  partNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 0 })
  @Min(0)
  position?: number;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}

export class CreateMaintenanceRecordDto {
  /** Made by a client that saves offline; sending the same create again is safe. */
  @IsOptional()
  @IsUUID()
  id?: string;

  @IsDateString()
  serviceDate!: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 0 })
  @Min(0)
  odometer!: number;

  @IsEnum(MaintenanceCategory)
  category!: MaintenanceCategory;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  workshopName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  invoiceNumber?: string;

  @IsOptional()
  @IsString()
  @Length(3, 3)
  currencyCode?: string;

  @IsOptional()
  @IsEnum(MaintenanceSource)
  source?: MaintenanceSource;

  @IsOptional()
  @IsEnum(MaintenanceRecordStatus)
  status?: MaintenanceRecordStatus;

  @Transform(({ value }) => roundMoney(value))
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  totalCost!: number;

  @IsOptional()
  @Transform(({ value }) => roundMoney(value))
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  laborCost?: number;

  @IsOptional()
  @Transform(({ value }) => roundMoney(value))
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  partsCost?: number;

  @IsOptional()
  @Transform(({ value }) => roundMoney(value))
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  fluidsCost?: number;

  @IsOptional()
  @Transform(({ value }) => roundMoney(value))
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  taxCost?: number;

  @IsOptional()
  @Transform(({ value }) => roundMoney(value))
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  discountAmount?: number;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;

  @IsOptional()
  @IsDateString()
  nextDueDate?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 0 })
  @Min(0)
  nextDueOdometer?: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateMaintenanceLineItemDto)
  lineItems?: CreateMaintenanceLineItemDto[];

  /**
   * The reminder this service answers. A confirmed save completes it and
   * schedules its next occurrence from this record; it is not stored.
   */
  @IsOptional()
  @IsUUID()
  reminderId?: string;
}
