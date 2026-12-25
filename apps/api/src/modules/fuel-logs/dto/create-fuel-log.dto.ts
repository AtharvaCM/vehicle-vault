import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateFuelLogDto {
  /** Made by a client that saves offline; sending the same create again is safe. */
  @IsOptional()
  @IsUUID()
  id?: string;

  @IsDateString()
  date!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  odometer!: number;

  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  quantity!: number;

  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  price!: number;

  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  totalCost!: number;

  @IsOptional()
  @IsBoolean()
  isFullTank?: boolean;

  /** In kg/m³. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  @Max(2000)
  density?: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  paymentMethod?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  location?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}
