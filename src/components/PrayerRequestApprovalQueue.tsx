'use client';

import { useState } from 'react';
import { usePrayerPraise, PrayerPraiseItem } from '@/hooks/usePrayerPraise';
import { CheckIcon, XMarkIcon, PencilIcon } from '@heroicons/react/24/outline';
import { sendUrgentPrayerRequestEmail, getEmailSubscribers } from '@/lib/email/emailService';
import DataLoadError from '@/components/DataLoadError';

interface EditingItem {
  id: string;
  title: string;
  description: string;
  priority: 'Urgent' | 'Batched' | undefined;
}

export default function PrayerRequestApprovalQueue() {
  const { items, loading, error, retry, updateApprovalStatus, updatePrayerRequest } = usePrayerPraise(undefined, true);
  const [editingItem, setEditingItem] = useState<EditingItem | null>(null);

  const pendingItems = items.filter(item => item.approvalStatus === 'pending');

  const handleApprove = async (id: string) => {
    try {
      const item = items.find(i => i.id === id);
      if (!item) return;

      // For praise reports, automatically set priority to Batched
      const priority = item.type === 'praise' ? 'Batched' : editingItem?.priority;

      // For prayer requests, ensure priority is selected
      if (item.type === 'prayer' && !priority) {
        throw new Error('Please select a priority before approving');
      }

      // Update the item with priority
      await updatePrayerRequest(id, {
        ...(editingItem?.id === id ? {
          title: editingItem.title,
          description: editingItem.description,
        } : {}),
        priority: priority as 'Urgent' | 'Batched',
        isSent: priority === 'Urgent' // Set isSent to true for urgent items since they're sent immediately
      });

      // Approve the request
      await updateApprovalStatus(id, 'approved');

      // If it's an urgent prayer request, send email notification
      if (item.type === 'prayer' && priority === 'Urgent' && !item.isAdminOnly) {
        try {
          const subscribers = await getEmailSubscribers();
          await sendUrgentPrayerRequestEmail(subscribers, {
            title: editingItem?.id === id ? editingItem.title : item.title,
            description: editingItem?.id === id ? editingItem.description : item.description,
            author: item.author,
            isAnonymous: item.isAnonymous,
            type: item.type
          });
        } catch (error) {
          console.error('Failed to send urgent prayer request email:', error);
          // Don't throw error here as the approval was successful
        }
      }

      setEditingItem(null);
    } catch (error) {
      console.error('Failed to approve request:', error);
    }
  };

  const handleReject = async (id: string) => {
    try {
      await updateApprovalStatus(id, 'rejected');
      if (editingItem?.id === id) {
        setEditingItem(null);
      }
    } catch (error) {
      console.error('Failed to reject request:', error);
    }
  };

  const handleEdit = (item: PrayerPraiseItem) => {
    setEditingItem({
      id: item.id,
      title: item.title,
      description: item.description,
      priority: item.priority || undefined
    });
  };

  const handleCancelEdit = () => {
    setEditingItem(null);
  };

  if (loading) {
    return (
      <div className="text-center py-4">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-coral mx-auto"></div>
      </div>
    );
  }

  if (error) {
    return (
      <DataLoadError message={error} onRetry={retry} />
    );
  }

  if (pendingItems.length === 0) {
    return (
      <div className="text-text-muted text-center py-4">
        No pending prayer requests to approve.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        {pendingItems.map((item) => (
          <div
            key={item.id}
            className="bg-white rounded-lg p-4 space-y-3"
          >
            <div className="flex items-start justify-between">
              <div className="flex-1">
                {editingItem?.id === item.id ? (
                  <div className="space-y-3">
                    <input
                      type="text"
                      aria-label="Prayer request title"
                      value={editingItem.title}
                      onChange={(e) => setEditingItem({ ...editingItem, title: e.target.value })}
                      className="w-full px-3 py-2 bg-white border border-border rounded-md text-charcoal"
                    />
                    <textarea
                      aria-label="Prayer request description"
                      value={editingItem.description}
                      onChange={(e) => setEditingItem({ ...editingItem, description: e.target.value })}
                      className="w-full px-3 py-2 bg-white border border-border rounded-md text-charcoal min-h-[100px]"
                    />
                    {item.type === 'prayer' && (
                      <select
                        aria-label="Prayer request priority (required)"
                        value={editingItem.priority || ''}
                        onChange={(e) => setEditingItem({ ...editingItem, priority: e.target.value ? e.target.value as 'Urgent' | 'Batched' : undefined })}
                        className="w-full px-3 py-2 bg-white border border-border rounded-md text-charcoal"
                        required
                      >
                        <option value="">Select priority (required)</option>
                        <option value="Urgent">Urgent</option>
                        <option value="Batched">Batched</option>
                      </select>
                    )}
                  </div>
                ) : (
                  <>
                    <h3 className="text-lg font-medium text-charcoal">
                      {item.title}
                    </h3>
                    <p className="text-sm text-gray-600">
                      {item.type === 'prayer' ? 'Prayer Request' : 'Praise Report'} by{' '}
                      {item.isAnonymous ? 'Anonymous' : item.author.name} •{' '}
                      {new Date(item.dateCreated).toLocaleDateString()}
                    </p>
                    <p className="text-gray-700 text-sm mt-2">
                      {item.description}
                    </p>
                  </>
                )}
              </div>
              <div className="flex space-x-2">
                {editingItem?.id === item.id ? (
                  <>
                    <button
                      onClick={() => handleApprove(item.id)}
                      className="inline-flex items-center px-2.5 py-1.5 border border-transparent text-xs font-medium rounded shadow-sm text-white bg-green-600 hover:bg-green-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-green-500"
                    >
                      <CheckIcon className="h-4 w-4 mr-1" />
                      Save & Approve
                    </button>
                    <button
                      onClick={handleCancelEdit}
                      className="inline-flex items-center px-2.5 py-1.5 border border-transparent text-xs font-medium rounded shadow-sm text-white bg-gray-600 hover:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-gray-500"
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      onClick={() => handleEdit(item)}
                      className="inline-flex items-center px-2.5 py-1.5 border border-transparent text-xs font-medium rounded shadow-sm text-white bg-blue-600 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500"
                    >
                      <PencilIcon className="h-4 w-4 mr-1" />
                      Edit
                    </button>
                    <button
                      onClick={() => item.type === 'prayer' && !item.priority ? handleEdit(item) : handleApprove(item.id)}
                      className="inline-flex items-center px-2.5 py-1.5 border border-transparent text-xs font-medium rounded shadow-sm text-white bg-green-600 hover:bg-green-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-green-500"
                    >
                      {item.type === 'prayer' && !item.priority ? (
                        <>
                          <PencilIcon className="h-4 w-4 mr-1" />
                          Choose Priority
                        </>
                      ) : (
                        <>
                          <CheckIcon className="h-4 w-4 mr-1" />
                          Approve
                        </>
                      )}
                    </button>
                    <button
                      onClick={() => handleReject(item.id)}
                      className="inline-flex items-center px-2.5 py-1.5 border border-transparent text-xs font-medium rounded shadow-sm text-white bg-red-600 hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-red-500"
                    >
                      <XMarkIcon className="h-4 w-4 mr-1" />
                      Reject
                    </button>
                  </>
                )}
              </div>
            </div>
            {item.isAdminOnly && (
              <p className="text-xs text-amber-500">
                Note: This request will only be visible to admins
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
