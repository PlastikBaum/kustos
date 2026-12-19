package app

import (
	"context"
	"errors"
	"testing"
)

func TestPrepareAndRunElevationJob(t *testing.T) {
	service, st := newSettingsService(t)
	t.Setenv("KUSTOS_DATA_DIR", st.Dir())
	plan := persistencePlan("plan_elevated", service.currentPolicySignature())
	plan.RequiresRoot = true
	plan.Hash, _ = PlanHash(plan)
	if err := service.plans.Save(plan); err != nil {
		t.Fatal(err)
	}
	challenge, err := service.PlanChallenge(plan.ID)
	if err != nil {
		t.Fatal(err)
	}
	token, err := service.ConfirmPlan(plan.ID, challenge)
	if err != nil {
		t.Fatal(err)
	}
	jobID, err := service.PrepareElevationJob(plan.ID, token)
	if err != nil {
		t.Fatalf("PrepareElevationJob() error = %v", err)
	}
	if _, err := service.authorizer.Consume(context.Background(), token); !errors.Is(err, ErrTokenNotFound) {
		t.Fatalf("plan token Consume() after job prepare = %v, want ErrTokenNotFound", err)
	}
	job, found, err := service.readElevationJob(jobID)
	if err != nil || !found || job.PlanID != plan.ID || job.PlanHash != plan.Hash {
		t.Fatalf("job = %+v, found = %v, error = %v", job, found, err)
	}
	if err := runElevationJob(jobID, false); !errors.Is(err, ErrElevationRequired) {
		t.Fatalf("runElevationJob(false) error = %v, want ErrElevationRequired", err)
	}
	if _, found, err := service.readElevationJob(jobID); err != nil || !found {
		t.Fatalf("job disappeared after elevation refusal: found=%v err=%v", found, err)
	}
	if err := runElevationJob(jobID, true); err != nil {
		t.Fatalf("runElevationJob(true) error = %v", err)
	}
	if _, found, err := service.readElevationJob(jobID); err != nil || found {
		t.Fatalf("job was not consumed: found=%v err=%v", found, err)
	}
	if err := runElevationJob(jobID, true); err == nil {
		t.Fatal("consumed elevation job ran a second time")
	}
}

func TestPrepareElevationJobRequiresElevatedPlan(t *testing.T) {
	service, _ := newSettingsService(t)
	plan := persistencePlan("plan_not_elevated", service.currentPolicySignature())
	if err := service.plans.Save(plan); err != nil {
		t.Fatal(err)
	}
	challenge, err := service.PlanChallenge(plan.ID)
	if err != nil {
		t.Fatal(err)
	}
	token, err := service.ConfirmPlan(plan.ID, challenge)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := service.PrepareElevationJob(plan.ID, token); err == nil {
		t.Fatal("PrepareElevationJob() accepted a non-elevated plan")
	}
}
