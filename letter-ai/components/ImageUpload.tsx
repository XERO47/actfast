"use client";

import { useState, useCallback } from "react";
import { UploadedImage } from "@/lib/types/document";

interface ImageUploadProps {
    images: UploadedImage[];
    onImagesChange: (images: UploadedImage[]) => void;
    onUpload: (file: File) => Promise<void>;
}

export default function ImageUpload({ images, onImagesChange, onUpload }: ImageUploadProps) {
    const [isDragging, setIsDragging] = useState(false);
    const [uploading, setUploading] = useState(false);

    const handleDragOver = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(true);
    }, []);

    const handleDragLeave = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(false);
    }, []);

    const handleDrop = useCallback(async (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(false);

        const files = Array.from(e.dataTransfer.files).filter(file =>
            file.type.startsWith('image/')
        );

        for (const file of files) {
            setUploading(true);
            await onUpload(file);
            setUploading(false);
        }
    }, [onUpload]);

    const handleFileSelect = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = e.target.files;
        if (!files) return;

        for (const file of Array.from(files)) {
            setUploading(true);
            await onUpload(file);
            setUploading(false);
        }

        e.target.value = '';
    }, [onUpload]);

    const removeImage = useCallback((id: string) => {
        onImagesChange(images.filter(img => img.id !== id));
    }, [images, onImagesChange]);

    return (
        <div className="space-y-4">
            {/* Upload Zone */}
            <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                className={`upload-zone rounded-lg p-8 text-center cursor-pointer transition-all ${isDragging ? 'drag-active' : ''
                    }`}
            >
                <input
                    type="file"
                    id="image-upload"
                    className="hidden"
                    accept="image/*"
                    multiple
                    onChange={handleFileSelect}
                />
                <label htmlFor="image-upload" className="cursor-pointer">
                    <div className="flex flex-col items-center gap-3">
                        <svg
                            className="w-12 h-12 text-slate-400"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                        >
                            <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                            />
                        </svg>
                        <div>
                            <p className="text-slate-700 font-medium">
                                {uploading ? 'Uploading...' : 'Drop images here or click to upload'}
                            </p>
                            <p className="text-slate-500 text-sm mt-1">
                                PNG, JPG up to 10MB
                            </p>
                        </div>
                    </div>
                </label>
            </div>

            {/* Image Grid */}
            {images.length > 0 && (
                <div className="grid grid-cols-3 gap-3">
                    {images.map((image) => (
                        <div
                            key={image.id}
                            className="relative group rounded-lg overflow-hidden border border-slate-200 hover-lift"
                        >
                            <img
                                src={image.url}
                                alt={image.name}
                                className="w-full h-24 object-cover"
                            />
                            <button
                                onClick={() => removeImage(image.id)}
                                className="absolute top-1 right-1 bg-red-500 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                            >
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                </svg>
                            </button>
                            <div className="absolute bottom-0 left-0 right-0 bg-black bg-opacity-50 text-white text-xs p-1 truncate">
                                {image.name}
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
