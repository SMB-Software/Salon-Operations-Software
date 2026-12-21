import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  type StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { MAX_ATTACHMENT_BYTES } from '@salon/shared';
import type { PaginatedResult } from '../../common/dto/pagination.dto.js';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator.js';
import {
  CreateExpenseCategoryDto,
  CreateExpenseDto,
  type ExpenseCategoryResponseDto,
  ExpenseFilterQuery,
  type ExpenseResponseDto,
  type ExpenseTotalsDto,
  ExportExpensesQuery,
  type FileLinkDto,
  ListExpenseCategoriesQuery,
  ListExpensesQuery,
  UpdateExpenseCategoryDto,
  UpdateExpenseDto,
  VoidExpenseDto,
} from './dto/expenses.dto.js';
import { ExpenseCategoriesService } from './expense-categories.service.js';
import { ExpensesService, type UploadedFileInput } from './expenses.service.js';

@ApiTags('Expenses')
@ApiBearerAuth('access-token')
@Controller('expenses')
export class ExpensesController {
  constructor(
    private readonly expenses: ExpensesService,
    private readonly categories: ExpenseCategoriesService,
  ) {}

  // --- Categories (static paths before :id) ---------------------------------------

  @Get('categories')
  @RequirePermissions('expenses.view')
  @ApiOperation({ summary: 'Expense categories (a usual set is created on first use)' })
  listCategories(
    @Query() query: ListExpenseCategoriesQuery,
  ): Promise<ExpenseCategoryResponseDto[]> {
    return this.categories.list(query);
  }

  @Post('categories')
  @RequirePermissions('expenses.manage')
  @ApiOperation({ summary: 'Add an expense category' })
  @ApiConflictResponse({ description: 'CATEGORY_NAME_TAKEN' })
  createCategory(@Body() dto: CreateExpenseCategoryDto): Promise<ExpenseCategoryResponseDto> {
    return this.categories.create(dto);
  }

  @Patch('categories/:id')
  @RequirePermissions('expenses.manage')
  @ApiOperation({ summary: 'Rename or retire an expense category' })
  @ApiConflictResponse({ description: 'CATEGORY_NAME_TAKEN' })
  updateCategory(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateExpenseCategoryDto,
  ): Promise<ExpenseCategoryResponseDto> {
    return this.categories.update(id, dto);
  }

  // --- Expenses ---------------------------------------------------------------------

  @Get()
  @RequirePermissions('expenses.view')
  @ApiOperation({ summary: 'Expenses at accessible branches (default: active), newest first' })
  list(@Query() query: ListExpensesQuery): Promise<PaginatedResult<ExpenseResponseDto>> {
    return this.expenses.list(query);
  }

  @Get('totals')
  @RequirePermissions('expenses.view')
  @ApiOperation({ summary: 'Count and sum of the expenses a filter matches' })
  totals(@Query() query: ExpenseFilterQuery): Promise<ExpenseTotalsDto> {
    return this.expenses.totals(query);
  }

  @Get('export')
  @RequirePermissions('expenses.view', 'reports.export')
  @ApiOperation({ summary: 'Expenses a filter matches as CSV or Excel (audited)' })
  @ApiUnprocessableEntityResponse({ description: 'EXPORT_TOO_LARGE' })
  export(@Query() query: ExportExpensesQuery): Promise<StreamableFile> {
    return this.expenses.export(query);
  }

  @Get(':id')
  @RequirePermissions('expenses.view')
  @ApiOperation({ summary: 'One expense with its receipts' })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<ExpenseResponseDto> {
    return this.expenses.get(id);
  }

  @Post()
  @RequirePermissions('expenses.manage')
  @ApiOperation({ summary: 'Record an expense' })
  @ApiUnprocessableEntityResponse({ description: 'UNKNOWN_CATEGORY, FUTURE_DATE' })
  create(@Body() dto: CreateExpenseDto): Promise<ExpenseResponseDto> {
    return this.expenses.create(dto);
  }

  @Patch(':id')
  @RequirePermissions('expenses.manage')
  @ApiOperation({ summary: 'Correct an active expense (audited)' })
  @ApiConflictResponse({ description: 'EXPENSE_VOID' })
  @ApiUnprocessableEntityResponse({ description: 'UNKNOWN_CATEGORY, FUTURE_DATE' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateExpenseDto,
  ): Promise<ExpenseResponseDto> {
    return this.expenses.update(id, dto);
  }

  @Post(':id/void')
  @HttpCode(200)
  @RequirePermissions('expenses.manage')
  @ApiOperation({ summary: 'Void an expense recorded by mistake (kept, left out of reports)' })
  @ApiConflictResponse({ description: 'EXPENSE_VOID' })
  void(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VoidExpenseDto,
  ): Promise<ExpenseResponseDto> {
    return this.expenses.void(id, dto);
  }

  // --- Receipts -----------------------------------------------------------------------

  @Post(':id/attachments')
  @RequirePermissions('expenses.manage')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 1, fields: 0 } }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } },
  })
  @ApiOperation({ summary: 'Attach a receipt: JPEG, PNG, WebP or PDF, at most 5 MB (413 above)' })
  @ApiConflictResponse({ description: 'EXPENSE_VOID' })
  @ApiUnprocessableEntityResponse({
    description: 'FILE_REQUIRED, FILE_TOO_LARGE, UNSUPPORTED_FILE_TYPE, TOO_MANY_ATTACHMENTS',
  })
  addAttachment(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: UploadedFileInput | undefined,
  ): Promise<ExpenseResponseDto> {
    return this.expenses.addAttachment(id, file);
  }

  @Get(':id/attachments/:attachmentId/link')
  @RequirePermissions('expenses.view')
  @ApiOperation({ summary: 'A link to open a receipt, valid for a few minutes' })
  attachmentLink(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
  ): Promise<FileLinkDto> {
    return this.expenses.attachmentLink(id, attachmentId);
  }

  @Delete(':id/attachments/:attachmentId')
  @RequirePermissions('expenses.manage')
  @ApiOperation({ summary: 'Remove a receipt from an active expense' })
  @ApiConflictResponse({ description: 'EXPENSE_VOID' })
  removeAttachment(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
  ): Promise<ExpenseResponseDto> {
    return this.expenses.removeAttachment(id, attachmentId);
  }
}
