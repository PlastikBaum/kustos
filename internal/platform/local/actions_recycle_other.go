//go:build !windows

package local

import (
	"context"
	"errors"
)

// Recycle is only available on Windows.
func (FileActions) Recycle(context.Context, string) error {
	return errors.New("recycle bin is only supported on Windows")
}
