import { useEffect, useRef, useState } from 'react'
import { uploadAdminMedia } from './api/admin-products.api'
import './AdminMediaUploader.css'

const FORMATS = {
  image: {
    accept: 'image/jpeg,image/png,image/webp,image/avif',
    types: new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']),
    extensions: /\.(jpe?g|png|webp|avif)$/i,
    title: 'Image',
  },
  video: {
    accept: 'video/mp4,video/webm',
    types: new Set(['video/mp4', 'video/webm']),
    extensions: /\.(mp4|webm)$/i,
    title: 'Video',
  },
}

export default function AdminMediaUploader({ kind, limit, disabled = false, onUploaded, multiple = false, maxFiles = 20 }) {
  const [files, setFiles] = useState([])
  const [previewUrls, setPreviewUrls] = useState([])
  const [uploadedAssets, setUploadedAssets] = useState([])
  const [status, setStatus] = useState('idle')
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)
  const inputRef = useRef(null)
  const format = FORMATS[kind]
  const previewIsVideo = kind === 'video'

  useEffect(() => () => previewUrls.forEach((url) => URL.revokeObjectURL(url)), [previewUrls])

  function chooseFiles(selectedFiles) {
    setError('')
    setUploadedAssets([])
    setProgress(0)
    const selected = Array.from(selectedFiles || [])
    if (!selected.length) {
      setFiles([])
      setPreviewUrls([])
      setStatus('idle')
      return
    }
    if ((!multiple && selected.length > 1) || selected.length > maxFiles) {
      setFiles([])
      setPreviewUrls([])
      setStatus('error')
      setError(`Choose ${multiple ? `up to ${maxFiles}` : 'one'} file${multiple && maxFiles !== 1 ? 's' : ''} at a time.`)
      return
    }
    const invalid = selected.find((file) => !format.types.has(file.type) && !format.extensions.test(file.name))
    if (invalid) {
      setFiles([])
      setPreviewUrls([])
      setStatus('error')
      setError(`Choose supported ${format.title.toLowerCase()} formats: ${format.accept.split(',').map((type) => type.split('/')[1].toUpperCase()).join(', ')}.`)
      return
    }
    const tooLarge = selected.find((file) => file.size <= 0 || file.size > limit)
    if (tooLarge) {
      setFiles([])
      setPreviewUrls([])
      setStatus('error')
      setError(tooLarge.size > limit
        ? `${tooLarge.name} exceeds the ${formatBytes(limit)} limit.`
        : `${tooLarge.name} is empty.`)
      return
    }
    setFiles(selected)
    setPreviewUrls(selected.map((file) => URL.createObjectURL(file)))
    setStatus('selected')
  }

  async function upload() {
    if (!files.length || disabled || status === 'uploading') return
    setStatus('uploading')
    setProgress(0)
    setError('')
    try {
      const completed = [...uploadedAssets]
      const totalBytes = files.reduce((total, file) => total + file.size, 0)
      let completedBytes = files.reduce((total, file, index) => total + (completed[index] ? file.size : 0), 0)
      for (let index = 0; index < files.length; index += 1) {
        if (completed[index]) continue
        const uploaded = await uploadAdminMedia(files[index], kind, (fileProgress) => {
          setProgress(Math.round(((completedBytes + (files[index].size * fileProgress / 100)) / totalBytes) * 100))
        })
        await onUploaded?.(uploaded)
        completed[index] = uploaded
        completedBytes += files[index].size
        setUploadedAssets([...completed])
      }
      setStatus('uploaded')
    } catch (uploadError) {
      setStatus('error')
      setError(uploadError.message || 'The file could not be uploaded. Try again.')
    }
  }

  return (
    <section className={`admin-media-uploader${dragging ? ' is-dragging' : ''}`} aria-label={`${format.title} upload`}>
      <div className="admin-media-uploader-heading">
        <span className="admin-media-uploader-icon" aria-hidden="true">{previewIsVideo ? '▶' : '▧'}</span>
        <div>
          <h3>Upload {format.title.toLowerCase()}</h3>
          <p>{previewIsVideo ? 'MP4 or WebM' : 'JPEG, PNG, WebP or AVIF'} · up to {formatBytes(limit)}</p>
        </div>
      </div>

      <div
        className="admin-media-dropzone"
        onDragOver={(event) => { event.preventDefault(); if (!disabled) setDragging(true) }}
        onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false) }}
        onDrop={(event) => { event.preventDefault(); setDragging(false); if (!disabled) chooseFiles(event.dataTransfer.files) }}
      >
        {previewUrls.length
          ? <div className={`admin-media-upload-preview${multiple ? ' is-multiple' : ''}`}>
              {previewUrls.map((previewUrl, index) => (
                previewIsVideo
                  ? <video key={previewUrl} src={previewUrl} controls preload="metadata" aria-label={`Preview of ${files[index]?.name || 'selected video'}`}>Video preview is not supported by this browser.</video>
                  : <img key={previewUrl} src={previewUrl} alt={`Preview of ${files[index]?.name || 'selected image'}`} />
              ))}
            </div>
          : <div className="admin-media-drop-prompt">
              <span aria-hidden="true">{previewIsVideo ? '▶' : '▧'}</span>
              <strong>Drop a {format.title.toLowerCase()} here</strong>
              <small>or browse files from your computer</small>
            </div>}
        <input
          ref={inputRef}
          className="admin-media-file-input"
          type="file"
          accept={format.accept}
          multiple={multiple}
          disabled={disabled}
          onChange={(event) => { chooseFiles(event.target.files); event.target.value = '' }}
          aria-label={`Choose ${format.title.toLowerCase()} file`}
        />
        <div className="admin-media-uploader-actions">
          <button type="button" className="admin-media-uploader-button is-secondary" onClick={() => inputRef.current?.click()} disabled={disabled || status === 'uploading'}>
            {files.length ? 'Replace selection' : 'Browse files'}
          </button>
          {files.length > uploadedAssets.length && status !== 'uploaded' && (
            <button type="button" className="admin-media-uploader-button is-primary" onClick={upload} disabled={disabled || status === 'uploading'}>
              {status === 'error' ? 'Retry upload' : status === 'uploading' ? 'Uploading…' : 'Upload file'}
            </button>
          )}
          {files.length > 0 && status === 'uploaded' && (
            <button type="button" className="admin-media-uploader-button is-secondary" onClick={() => chooseFiles(null)}>Clear</button>
          )}
        </div>
      </div>

      {files.map((selectedFile, index) => (
        <div className="admin-media-file-details" key={`${selectedFile.name}-${selectedFile.lastModified}-${index}`}>
          <strong>{selectedFile.name}</strong><span>{formatBytes(selectedFile.size)} · {selectedFile.type || 'Type inferred from file extension'}</span>
          {uploadedAssets[index] && <small className="admin-media-file-uploaded">Uploaded</small>}
        </div>
      ))}
      {status === 'uploading' && (
        <div className="admin-media-upload-progress" role="status" aria-live="polite">
          <div className="admin-media-upload-progress-copy"><span>Uploading securely</span><strong>{progress}%</strong></div>
          <progress max="100" value={progress}>{progress}%</progress>
        </div>
      )}
      {error && <p className="admin-media-upload-message is-error" role="alert">{error}</p>}
      {status === 'uploaded' && uploadedAssets.length > 0 && (
        <div className="admin-media-upload-message is-success" role="status">
          <strong>Upload complete.</strong>
          <span>{multiple ? 'Uploaded files are stored. Save their URLs to the relevant record to use them on the site.' : 'The file is stored. Save its URL to the relevant record to use it on the site.'}</span>
          {uploadedAssets.map((asset) => <code key={asset.path} title={asset.url}>{asset.url}</code>)}
        </div>
      )}
    </section>
  )
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return 'size unavailable'
  const units = ['B', 'KB', 'MB', 'GB']
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  return `${(bytes / (1024 ** index)).toFixed(index === 0 ? 0 : 1)} ${units[index]}`
}
