package app

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"path/filepath"
	"time"

	"kustos/internal/platform/local"
	windowsplatform "kustos/internal/platform/windows"
)

const elevationJobVersion = 1

// ElevationJob is a one-shot, job-scoped authorization written only after the
// user confirms a plan. It is bound to the plan hash and consumed by the
// elevated helper process.
type ElevationJob struct {
	Version         int       `json:"version"`
	ID              string    `json:"id"`
	PlanID          string    `json:"planId"`
	PlanHash        string    `json:"planHash"`
	PolicySignature string    `json:"policySignature"`
	Strategy        string    `json:"strategy"`
	Token           string    `json:"token"`
	CreatedAt       time.Time `json:"createdAt"`
}

type elevationJobAuthorizer struct {
	job ElevationJob
}

func (a *elevationJobAuthorizer) Challenge(context.Context, string) (string, error) {
	return "", errors.New("elevation job is pre-authorized by its job file")
}

func (a *elevationJobAuthorizer) Confirm(context.Context, string, string) (string, error) {
	return "", errors.New("elevation job is pre-authorized by its job file")
}

func (a *elevationJobAuthorizer) Consume(_ context.Context, token string) (string, error) {
	if subtle.ConstantTimeCompare([]byte(token), []byte(a.job.Token)) != 1 {
		return "", errors.New("elevation job token does not match")
	}
	return a.job.PlanID, nil
}

func elevationJobPath(jobID string) string {
	return "elevation/jobs/" + jobID + ".json"
}

// PrepareElevationJob validates and consumes the user's plan token, then writes
// a job file for the elevated helper. It does not launch anything.
func (s *Service) PrepareElevationJob(planID, token string) (string, error) {
	if s.settingsStore == nil || s.authorizer == nil {
		return "", ErrExecutionUnavailable
	}
	plan, err := s.plans.Get(planID)
	if err != nil {
		return "", err
	}
	if !plan.RequiresRoot {
		return "", errors.New("elevation job requires a plan that needs elevation")
	}
	if s.currentPolicySignature() != plan.PolicySignature {
		return "", fmt.Errorf("%w: %s", ErrPlanStale, plan.ID)
	}
	authorizedPlanID, err := s.authorizer.Consume(context.Background(), token)
	if err != nil {
		return "", err
	}
	if authorizedPlanID != plan.ID {
		return "", ErrTokenPlanMismatch
	}
	jobID, err := randomElevationID("job_")
	if err != nil {
		return "", err
	}
	jobToken, err := randomElevationID("jobtok_")
	if err != nil {
		return "", err
	}
	job := ElevationJob{
		Version:         elevationJobVersion,
		ID:              jobID,
		PlanID:          plan.ID,
		PlanHash:        plan.Hash,
		PolicySignature: plan.PolicySignature,
		Strategy:        s.currentExecutionStrategy(),
		Token:           jobToken,
		CreatedAt:       time.Now().UTC(),
	}
	if err := s.settingsStore.WriteJSON(elevationJobPath(jobID), job); err != nil {
		return "", fmt.Errorf("write elevation job: %w", err)
	}
	return jobID, nil
}

// LaunchElevationJob asks Windows to start the current executable elevated
// with the job ID. It does not silently elevate and cannot launch helper
// arguments other than a validated job ID.
func (s *Service) LaunchElevationJob(jobID string) error {
	if s.settingsStore == nil {
		return ErrExecutionUnavailable
	}
	if _, ok, err := s.readElevationJob(jobID); err != nil {
		return err
	} else if !ok {
		return fmt.Errorf("elevation job %s not found", jobID)
	}
	if err := windowsplatform.LaunchSelfElevated("--elevated-job", jobID); err != nil {
		_ = s.settingsStore.Remove(elevationJobPath(jobID))
		return err
	}
	return nil
}

func (s *Service) readElevationJob(jobID string) (ElevationJob, bool, error) {
	if !validStoredID(jobID) {
		return ElevationJob{}, false, fmt.Errorf("invalid elevation job id %q", jobID)
	}
	var job ElevationJob
	found, err := s.settingsStore.ReadJSON(elevationJobPath(jobID), &job)
	if err != nil || !found {
		return ElevationJob{}, found, err
	}
	if job.Version != elevationJobVersion || job.ID != jobID || job.PlanID == "" || job.PlanHash == "" || job.Token == "" {
		return ElevationJob{}, false, fmt.Errorf("invalid elevation job %q", jobID)
	}
	return job, true, nil
}

// RunElevationJob executes one job in an already-elevated helper process. The
// job file is consumed before the file action and cannot be replayed.
func RunElevationJob(jobID string) error {
	return runElevationJob(jobID, windowsplatform.IsElevated())
}

func runElevationJob(jobID string, elevated bool) error {
	service, err := NewLocal()
	if err != nil {
		return err
	}
	if service.settingsStore == nil {
		return ErrExecutionUnavailable
	}
	job, found, err := service.readElevationJob(jobID)
	if err != nil {
		return err
	}
	if !found {
		return fmt.Errorf("elevation job %s not found", jobID)
	}
	if !elevated {
		return ErrElevationRequired
	}
	plan, err := service.plans.Get(job.PlanID)
	if err != nil {
		return err
	}
	if plan.Hash != job.PlanHash || plan.PolicySignature != job.PolicySignature {
		return ErrTokenPlanMismatch
	}
	if err := service.settingsStore.Remove(elevationJobPath(jobID)); err != nil {
		return err
	}
	executor, err := NewQuarantineExecutor(QuarantineExecutorOptions{
		Plans:           service.plans,
		Authorizer:      &elevationJobAuthorizer{job: job},
		FS:              local.FileSystem{},
		Process:         local.Process{},
		Actions:         local.FileActions{},
		Journal:         service.journal,
		Clock:           local.SystemClock{},
		Protection:      service.currentProtection,
		PolicySignature: service.currentPolicySignature,
		Strategy:        service.currentExecutionStrategy,
		Elevated:        func() bool { return elevated },
		QuarantineRoot:  filepath.Join(service.settingsStore.Dir(), "quarantine"),
	})
	if err != nil {
		return err
	}
	_, err = executor.ExecuteWithID(context.Background(), plan, job.Token, nil)
	return err
}

func randomElevationID(prefix string) (string, error) {
	var raw [16]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", fmt.Errorf("generate elevation id: %w", err)
	}
	return prefix + hex.EncodeToString(raw[:]), nil
}
