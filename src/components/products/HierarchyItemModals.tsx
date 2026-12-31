import React, { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { emitCacheInvalidation } from '../../lib/appCache';
import type { Category, SubCategory } from '../../types';
import { AnimatedModal } from '../common/Motion';

interface CategoryFormModalProps {
  isOpen: boolean;
  category?: Category | null;
  onClose: () => void;
  onSuccess: () => void;
}

export const CategoryFormModal: React.FC<CategoryFormModalProps> = ({
  isOpen,
  category,
  onClose,
  onSuccess,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setName(category?.name || '');
      setDescription(category?.description || '');
      setError(null);
    }
  }, [isOpen, category]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Category name is required.');
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);
      const { error: rpcErr } = await supabase.rpc('rpc_inventory_save_category', {
        p_id: category?.id || null,
        p_name: name.trim(),
        p_description: description.trim() || null,
      });
      if (rpcErr) throw rpcErr;

      emitCacheInvalidation('inventory_mutated');
      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to save category.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AnimatedModal
      isOpen={isOpen}
      onClose={onClose}
      closeOnBackdrop={!isSubmitting}
      panelClassName="bg-white border border-border rounded-xl shadow-2xl max-w-md w-full overflow-hidden"
    >
      {(requestClose) => (
        <>
          <div className="p-4 border-b border-border bg-light-background flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-xl">category</span>
              <h2 className="text-sm font-bold text-text-primary">
                {category ? 'Edit Category' : 'Add Category'}
              </h2>
            </div>
            <button
              type="button"
              onClick={requestClose}
              disabled={isSubmitting}
              className="p-1 text-text-muted hover:text-text-primary rounded-lg transition"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
            {error && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg flex items-center gap-2">
                <span className="material-symbols-outlined text-[16px]">error</span>
                <span>{error}</span>
              </div>
            )}

            <div>
              <label className="block font-bold text-text-primary mb-1">
                Category Name <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Wire, Switches, Pipes, Lights..."
                className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary"
              />
            </div>

            <div>
              <label className="block font-bold text-text-primary mb-1">
                Description (Optional)
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional category notes..."
                className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary"
              />
            </div>

            <div className="pt-2 flex justify-end gap-2 border-t border-border">
              <button
                type="button"
                onClick={requestClose}
                disabled={isSubmitting}
                className="px-4 py-2 border border-border rounded-lg font-semibold text-text-muted hover:bg-zinc-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-4 py-2 bg-primary hover:bg-primary-hover disabled:opacity-50 text-white font-bold rounded-lg"
              >
                {isSubmitting ? 'Saving...' : category ? 'Save Changes' : 'Create Category'}
              </button>
            </div>
          </form>
        </>
      )}
    </AnimatedModal>
  );
};

interface SubCategoryFormModalProps {
  isOpen: boolean;
  categories: Category[];
  initialCategoryId?: string;
  subCategory?: SubCategory | null;
  onClose: () => void;
  onSuccess: () => void;
}

export const SubCategoryFormModal: React.FC<SubCategoryFormModalProps> = ({
  isOpen,
  categories,
  initialCategoryId,
  subCategory,
  onClose,
  onSuccess,
}) => {
  const [catMode, setCatMode] = useState<'existing' | 'new'>('existing');
  const [categoryId, setCategoryId] = useState('');
  const [newCategoryName, setNewCategoryName] = useState('');
  const [name, setName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      const hasExisting = categories.length > 0;
      setCatMode(subCategory || hasExisting ? 'existing' : 'new');
      setCategoryId(subCategory?.category_id || initialCategoryId || categories[0]?.id || '');
      setNewCategoryName('');
      setName(subCategory?.name || '');
      setError(null);
    }
  }, [isOpen, subCategory, initialCategoryId, categories]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Sub-category name is required.');
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);

      let resolvedCatId = categoryId;
      if (!subCategory && catMode === 'new') {
        if (!newCategoryName.trim()) {
          setError('New category name is required.');
          setIsSubmitting(false);
          return;
        }
        const { data: createdCatId, error: catErr } = await supabase.rpc(
          'rpc_inventory_save_category',
          {
            p_id: null,
            p_name: newCategoryName.trim(),
            p_description: null,
          }
        );
        if (catErr) throw catErr;
        resolvedCatId = createdCatId as string;
      }

      if (!resolvedCatId) {
        setError('Parent category is required.');
        setIsSubmitting(false);
        return;
      }

      const { error: rpcErr } = await supabase.rpc('rpc_inventory_save_sub_category', {
        p_id: subCategory?.id || null,
        p_category_id: resolvedCatId,
        p_name: name.trim(),
      });
      if (rpcErr) throw rpcErr;

      emitCacheInvalidation('inventory_mutated');
      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to save sub-category.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AnimatedModal
      isOpen={isOpen}
      onClose={onClose}
      closeOnBackdrop={!isSubmitting}
      panelClassName="bg-white border border-border rounded-xl shadow-2xl max-w-md w-full overflow-hidden"
    >
      {(requestClose) => (
        <>
          <div className="p-4 border-b border-border bg-light-background flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-xl">folder_open</span>
              <h2 className="text-sm font-bold text-text-primary">
                {subCategory ? 'Edit Sub-Category' : 'Add Sub-Category'}
              </h2>
            </div>
            <button
              type="button"
              onClick={requestClose}
              disabled={isSubmitting}
              className="p-1 text-text-muted hover:text-text-primary rounded-lg transition"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
            {error && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg flex items-center gap-2">
                <span className="material-symbols-outlined text-[16px]">error</span>
                <span>{error}</span>
              </div>
            )}

            {!subCategory && categories.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCatMode('existing')}
                  className={`py-1.5 px-2.5 rounded-lg border font-bold text-[11px] transition ${
                    catMode === 'existing'
                      ? 'bg-primary/10 border-primary text-primary'
                      : 'bg-light-background border-border text-text-secondary'
                  }`}
                >
                  Existing Category
                </button>
                <button
                  type="button"
                  onClick={() => setCatMode('new')}
                  className={`py-1.5 px-2.5 rounded-lg border font-bold text-[11px] transition ${
                    catMode === 'new'
                      ? 'bg-primary/10 border-primary text-primary'
                      : 'bg-light-background border-border text-text-secondary'
                  }`}
                >
                  + New Category
                </button>
              </div>
            )}

            {!subCategory && catMode === 'new' ? (
              <div>
                <label className="block font-bold text-text-primary mb-1">
                  Category Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder="e.g. Wire, Switches..."
                  className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary font-semibold"
                />
              </div>
            ) : (
              <div>
                <label className="block font-bold text-text-primary mb-1">
                  Category <span className="text-red-500">*</span>
                </label>
                <select
                  required
                  disabled={Boolean(subCategory)}
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full px-3 py-2 border border-border rounded-lg bg-light-background disabled:opacity-70 focus:bg-white focus:ring-1 focus:ring-primary font-semibold"
                >
                  <option value="" disabled>
                    Select Category...
                  </option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block font-bold text-text-primary mb-1">
                Sub-Category Name <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Ligend Wire, Polycab, Anchor..."
                className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary"
              />
            </div>

            <div className="pt-2 flex justify-end gap-2 border-t border-border">
              <button
                type="button"
                onClick={requestClose}
                disabled={isSubmitting}
                className="px-4 py-2 border border-border rounded-lg font-semibold text-text-muted hover:bg-zinc-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-4 py-2 bg-primary hover:bg-primary-hover disabled:opacity-50 text-white font-bold rounded-lg"
              >
                {isSubmitting ? 'Saving...' : subCategory ? 'Save Changes' : 'Add Sub-Category'}
              </button>
            </div>
          </form>
        </>
      )}
    </AnimatedModal>
  );
};

export interface DeleteCategoryTarget {
  level: 'category' | 'sub_category' | 'product';
  id: string;
  label: string;
  detail?: string;
}

interface DeleteCategoryConfirmModalProps {
  target: DeleteCategoryTarget | null;
  onClose: () => void;
  onSuccess: () => void;
}

export const DeleteCategoryConfirmModal: React.FC<DeleteCategoryConfirmModalProps> = ({
  target,
  onClose,
  onSuccess,
}) => {
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
  }, [target]);

  const handleDelete = async () => {
    if (!target) return;
    try {
      setIsDeleting(true);
      setError(null);

      let rpcError: any = null;
      if (target.level === 'category') {
        const res = await supabase.rpc('rpc_inventory_delete_category', {
          p_category_id: target.id,
        });
        rpcError = res.error;
      } else if (target.level === 'sub_category') {
        const res = await supabase.rpc('rpc_inventory_delete_sub_category', {
          p_sub_category_id: target.id,
        });
        rpcError = res.error;
      } else {
        const res = await supabase.rpc('rpc_inventory_delete_product', {
          p_product_id: target.id,
        });
        rpcError = res.error;
      }

      if (rpcError) throw rpcError;

      emitCacheInvalidation('inventory_mutated');
      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err.message || 'Delete failed.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <AnimatedModal
      isOpen={Boolean(target)}
      onClose={onClose}
      closeOnBackdrop={!isDeleting}
      panelClassName="bg-white border border-red-200 rounded-xl shadow-2xl max-w-md w-full overflow-hidden"
    >
      {(requestClose) => (
        <>
          <div className="p-4 border-b border-red-100 bg-red-50 flex items-center justify-between">
            <div className="flex items-center gap-2 text-red-900">
              <span className="material-symbols-outlined text-red-600 text-xl">delete_forever</span>
              <h2 className="text-sm font-bold">
                Confirm{' '}
                {target?.level === 'category'
                  ? 'Category'
                  : target?.level === 'sub_category'
                  ? 'Sub-Category'
                  : 'Product'}{' '}
                Removal
              </h2>
            </div>
            <button
              type="button"
              onClick={requestClose}
              disabled={isDeleting}
              className="p-1 text-red-700 hover:bg-red-100 rounded-lg"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>

          <div className="p-5 space-y-3 text-xs">
            {error && (
              <div className="p-2.5 bg-red-50 border border-red-200 text-red-700 rounded-lg">
                {error}
              </div>
            )}
            <p className="text-sm font-semibold text-text-primary">
              Remove &ldquo;{target?.label}&rdquo;?
            </p>
            {target?.detail && <p className="text-text-secondary">{target.detail}</p>}
            <p className="p-2.5 rounded-lg bg-light-background border border-border text-[11px] text-text-secondary">
              Past bills, customer ledger balances, and historical inventory movements remain safely preserved if any product has prior transactions.
            </p>

            <div className="pt-2 flex justify-end gap-2 border-t border-border">
              <button
                type="button"
                onClick={requestClose}
                disabled={isDeleting}
                className="px-4 py-2 border border-border rounded-lg font-semibold text-text-secondary hover:bg-zinc-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={isDeleting}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-bold rounded-lg"
              >
                {isDeleting ? 'Removing...' : 'Confirm Remove'}
              </button>
            </div>
          </div>
        </>
      )}
    </AnimatedModal>
  );
};
