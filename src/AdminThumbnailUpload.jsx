import { useRef, useState } from 'react'
import { uploadAdminMedia } from './api/admin-products.api'
import { useMediaStorageStatus } from './useMediaStorageStatus'
import './AdminThumbnailUpload.css'

const ACCEPTED_IMAGE = /\.(?:jpe?g|png|webp|svg)$/i
const MAX_DIMENSION = 600

function makeWebp(file) {
  return createImageBitmap(file).then((bitmap) => {
    const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Your browser could not prepare the selected image.')
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error('The selected image could not be compressed.'))
          return
        }
        const filename = `${file.name.replace(/\.[^.]+$/, '') || 'thumbnail'}.webp`
        resolve(new File([blob], filename, { type: 'image/webp' }))
      }, 'image/webp', 0.84)
    })
  })
}

export default function AdminThumbnailUpload({ value, onChange, disabled = false, limit = 10 * 1024 * 1024 }) {
  const mediaReadiness = useMediaStorageStatus()
  const uploadDisabled = disabled || !mediaReadiness.uploadAvailable
  const inputRef = useRef(null)
  const [useUrl, setUseUrl] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function selectFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!ACCEPTED_IMAGE.test(file.name) || (file.type && !file.type.startsWith('image/'))) {
      setError('Choose a PNG, JPG, WEBP, or SVG image.')
      return
    }
    if (!file.size || file.size > limit) {
      setError(`Choose an image smaller than ${(limit / (1024 * 1024)).toFixed(0)} MB.`)
      return
    }
    setBusy(true)
    setError('')
    try {
      const optimized = await makeWebp(file)
      const uploaded = await uploadAdminMedia(optimized, 'image')
      onChange(uploaded.url)
    } catch (uploadError) {
      setError(uploadError.message || 'Image upload failed. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="admin-thumbnail-control">
      <span className="admin-thumbnail-label">Thumbnail</span>
      <div className="admin-thumbnail-row">
        <div className={`admin-thumbnail-preview${value ? ' has-image' : ''}`}>
          {value ? <img src={value} alt="Thumbnail preview" /> : <span aria-hidden="true">▧</span>}
        </div>
        <div className="admin-thumbnail-actions">
          <input ref={inputRef} className="admin-thumbnail-file-input" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,.jpg,.jpeg,.png,.webp,.svg" onChange={selectFile} disabled={uploadDisabled} />
          <button type="button" className="admin-thumbnail-upload-button" disabled={uploadDisabled || busy} onClick={() => inputRef.current?.click()}>{busy ? 'Uploading…' : 'Upload/Add image'}</button>
          {value && <button type="button" className="admin-thumbnail-remove-button is-danger" disabled={disabled || busy} onClick={() => { onChange(''); setError('') }}>Remove image</button>}
          <button type="button" className="admin-thumbnail-url-toggle" onClick={() => setUseUrl((current) => !current)}>{useUrl ? 'Hide image URL' : 'Use image URL instead'}</button>
        </div>
      </div>
      {mediaReadiness.status === 'unavailable' && <p className="admin-thumbnail-error" role="status">Durable media storage is unavailable. File uploads are disabled; you can still use an existing public image URL.</p>}
      {mediaReadiness.status === 'error' && <p className="admin-thumbnail-error" role="status">Media storage status could not be checked. File uploads are disabled; you can still use an existing public image URL.</p>}
      {useUrl && <input className="admin-thumbnail-url-input" type="text" value={value?.startsWith('data:') ? '' : value || ''} placeholder="https://… or /uploads/image.webp" aria-label="Thumbnail image URL" onChange={(event) => onChange(event.target.value)} />}
      {error && <p className="admin-thumbnail-error" role="alert">{error}</p>}
      <small className="admin-thumbnail-help">PNG, JPG, WEBP or SVG · resized to 600px and stored in the configured or local media storage.</small>
    </div>
  )
}
