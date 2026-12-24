import {
  MaintenanceCategory,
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

import { CreateMaintenanceLineItemDto } from './create-maintenance-record.dto';
import { roundMoney } from '../../../common/transforms/round-money.transform';

export class UpdateMaintenanceRecordDto {
  @IsOptional()
  @IsDateString()
  serviceDate?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 0 })
  @Min(0)
  odometer?: number;

  @IsOptional()
  @IsEnum(MaintenanceCategory)
  category?: MaintenanceCategory;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  workshopName?: string | null;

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

  @IsOptional()
  @Transform(({ value }) => roundMoney(value))
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  totalCost?: number;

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
  notes?: string | null;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;

  @IsOptional()
  @IsDateString()
  nextDueDate?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 0 })
  @Min(0)
  nextDueOdometer?: number | null;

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
